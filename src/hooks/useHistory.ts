import { useState, useCallback, useRef, useEffect } from 'react'
import { getDb, withWriteLock } from '../lib/db'
import { flushWorkoutWrites } from './useWorkoutLog'
import { estimatedOneRepMax } from '../lib/calc'
import { MAIN_LIFTS } from '../lib/constants'
import { findMainLiftExerciseId, loadHistoryExercises } from '../lib/main-lifts'
import {
  addRollingAverage,
  createLatestRequest,
  e1rmChangeFromPreviousBlock,
  runSuffix,
  type E1rmDataPoint,
  type AllLiftsData,
} from '../lib/history-stats'

export type { E1rmDataPoint, AllLiftsData }

export interface VolumeDataPoint {
  label: string
  volume: number
  blockNum: number
  weekIndex: number
}

export interface SetLogEntry {
  id: string
  setIndex: number
  weight: number | null
  reps: number | null
  isCompleted: boolean
  loggedAt: string
  blockNum: number
  weekIndex: number
  cycle: number
}

export interface LiftStats {
  currentE1rm: number
  bestE1rm: number
  change: number
  trainingMax: number
}

interface SetLogRow {
  id: string
  set_index: number
  weight: number | null
  reps: number | null
  is_completed: number
  logged_at: string
  block_num: number
  week_index: number
  cycle: number
}

interface E1rmRow {
  block_num: number
  week_index: number
  cycle: number
  started_at: string
  weight: number
  reps: number
}

interface VolumeRow {
  block_num: number
  week_index: number
  cycle: number
  volume: number
  started_at: string
}

interface TmRow {
  value: number
}

export function useHistory(programId: string) {
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null)
  const [e1rmData, setE1rmData] = useState<E1rmDataPoint[]>([])
  const [volumeData, setVolumeData] = useState<VolumeDataPoint[]>([])
  const [setLogHistory, setSetLogHistory] = useState<SetLogEntry[]>([])
  const [stats, setStats] = useState<LiftStats | null>(null)
  const [allLiftsData, setAllLiftsData] = useState<AllLiftsData[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [overlayLoading, setOverlayLoading] = useState(false)
  const [overlayError, setOverlayError] = useState<string | null>(null)
  const requests = useRef(createLatestRequest())
  const overlays = useRef(createLatestRequest())
  const selected = useRef<string | null>(null)

  useEffect(() => {
    selected.current = null
    setSelectedExerciseId(null)
    setE1rmData([])
    setVolumeData([])
    setSetLogHistory([])
    setStats(null)
    setAllLiftsData([])
    setLoading(false)
    setOverlayLoading(false)
    setError(null)
    setOverlayError(null)
    return () => {
      selected.current = null
      requests.current.invalidate()
      overlays.current.invalidate()
    }
  }, [programId])

  const loadExerciseHistory = useCallback(
    async (exerciseId: string) => {
      const request = requests.current.begin()
      selected.current = exerciseId
      setLoading(true)
      setError(null)
      setStats(null)
      setE1rmData([])
      setVolumeData([])
      setSetLogHistory([])
      setSelectedExerciseId(exerciseId)
      try {
        // Flush queued set writes before reading so a just-completed set is
        // reflected immediately when the user switches tabs.
        await flushWorkoutWrites().catch(() => {})
        const db = await getDb()

        // Chronology matters: imported high block numbers can precede current blocks.
        const e1rmRows = await db.select<E1rmRow[]>(
          `SELECT wl.block_num, wl.week_index, wl.cycle, wl.started_at, sl.weight, sl.reps
           FROM set_logs sl
           JOIN workout_logs wl ON sl.workout_log_id = wl.id
           WHERE sl.exercise_id = ? AND wl.program_id = ?
             AND sl.is_completed = 1 AND sl.weight > 0 AND sl.reps > 0
           ORDER BY wl.started_at, wl.block_num, wl.week_index, wl.cycle, sl.set_index`,
          [exerciseId, programId],
        )

        // Each rollback generation keeps its own best e1RM per block/week.
        const grouped = new Map<string, { blockNum: number; weekIndex: number; cycle: number; bestE1rm: number }>()
        const startedAtByGroup = new Map<string, string>()
        for (const r of e1rmRows) {
          const key = `${r.block_num}_${r.week_index}_${r.cycle}`
          const e1rm = estimatedOneRepMax(r.weight, r.reps)
          const existing = grouped.get(key)
          if (!existing || e1rm > existing.bestE1rm) {
            grouped.set(key, { blockNum: r.block_num, weekIndex: r.week_index, cycle: r.cycle, bestE1rm: e1rm })
          }
          if (!startedAtByGroup.has(key)) startedAtByGroup.set(key, r.started_at)
        }
        const e1rmPoints = addRollingAverage(
          Array.from(grouped.values()).map((g) => ({
            label: `B${g.blockNum} W${g.weekIndex + 1}${runSuffix(g.cycle)}`,
            e1rm: g.bestE1rm,
            blockNum: g.blockNum,
            weekIndex: g.weekIndex,
            cycle: g.cycle,
            startedAt: startedAtByGroup.get(`${g.blockNum}_${g.weekIndex}_${g.cycle}`),
          })),
        )

        const volumeRows = await db.select<VolumeRow[]>(
          `SELECT wl.block_num, wl.week_index, wl.cycle, SUM(sl.weight * sl.reps) as volume,
                  MIN(wl.started_at) AS started_at
           FROM set_logs sl
           JOIN workout_logs wl ON sl.workout_log_id = wl.id
           WHERE sl.exercise_id = ? AND wl.program_id = ?
             AND sl.is_completed = 1 AND sl.weight > 0 AND sl.reps > 0
           GROUP BY wl.block_num, wl.week_index, wl.cycle
           ORDER BY MIN(wl.started_at), wl.block_num, wl.week_index, wl.cycle`,
          [exerciseId, programId],
        )
        const volumes = volumeRows.map((r) => ({
          label: `B${r.block_num} W${r.week_index + 1}${runSuffix(r.cycle)}`,
          volume: r.volume,
          blockNum: r.block_num,
          weekIndex: r.week_index,
        }))

        const logRows = await db.select<SetLogRow[]>(
          `SELECT sl.id, sl.set_index, sl.weight, sl.reps, sl.is_completed, sl.logged_at,
                  wl.block_num, wl.week_index, wl.cycle
           FROM set_logs sl
           JOIN workout_logs wl ON sl.workout_log_id = wl.id
           WHERE sl.exercise_id = ? AND wl.program_id = ?
             AND (sl.weight > 0 OR sl.reps > 0)
           ORDER BY wl.started_at DESC, wl.block_num DESC, wl.week_index DESC, wl.cycle DESC, sl.set_index`,
          [exerciseId, programId],
        )
        const logs = logRows.map((r) => ({
          id: r.id,
          setIndex: r.set_index,
          weight: r.weight,
          reps: r.reps,
          isCompleted: !!r.is_completed,
          loggedAt: r.logged_at,
          blockNum: r.block_num,
          weekIndex: r.week_index,
          cycle: r.cycle,
        }))

        const bestE1rm = e1rmPoints.reduce((max, p) => Math.max(max, p.e1rm), 0)
        const currentE1rm = e1rmPoints.length > 0 ? e1rmPoints[e1rmPoints.length - 1].e1rm : 0
        const change = e1rmChangeFromPreviousBlock(e1rmPoints)
        const tmRows = await db.select<TmRow[]>(
          `SELECT value FROM training_maxes WHERE exercise_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
          [exerciseId],
        )
        const trainingMax = tmRows.length > 0 ? tmRows[0].value : 0

        if (request.isCurrent()) {
          setE1rmData(e1rmPoints)
          setVolumeData(volumes)
          setSetLogHistory(logs)
          setStats({ currentE1rm, bestE1rm, change, trainingMax })
        }
      } catch (err) {
        if (request.isCurrent()) setError(err instanceof Error ? err.message : 'Unable to load history')
      } finally {
        if (request.isCurrent()) setLoading(false)
      }
    },
    [programId],
  )

  const loadAllLiftsOverlay = useCallback(async () => {
    const request = overlays.current.begin()
    setOverlayLoading(true)
    setOverlayError(null)
    setAllLiftsData([])
    try {
      await flushWorkoutWrites().catch(() => {})
      const db = await getDb()
      const results: AllLiftsData[] = []
      const exercises = await loadHistoryExercises(db, programId)

      for (const lift of MAIN_LIFTS) {
        const exerciseId = findMainLiftExerciseId(exercises, lift)
        if (!exerciseId) continue

        const rows = await db.select<Array<E1rmRow & { started_at: string }>>(
          `SELECT wl.block_num, wl.week_index, wl.cycle, wl.started_at, sl.weight, sl.reps
           FROM set_logs sl
           JOIN workout_logs wl ON sl.workout_log_id = wl.id
           WHERE sl.exercise_id = ? AND wl.program_id = ?
             AND sl.is_completed = 1 AND sl.weight > 0 AND sl.reps > 0
           ORDER BY wl.started_at, wl.block_num, wl.week_index, wl.cycle, sl.set_index`,
          [exerciseId, programId],
        )

        const grouped = new Map<string, { blockNum: number; weekIndex: number; cycle: number; bestE1rm: number; startedAt: string }>()
        for (const r of rows) {
          const key = `${r.block_num}_${r.week_index}_${r.cycle}`
          const e1rm = estimatedOneRepMax(r.weight, r.reps)
          const existing = grouped.get(key)
          if (!existing) {
            grouped.set(key, { blockNum: r.block_num, weekIndex: r.week_index, cycle: r.cycle, bestE1rm: e1rm, startedAt: r.started_at })
          } else if (e1rm > existing.bestE1rm) {
            // Keep the earliest timestamp for chronological chart ordering.
            existing.bestE1rm = e1rm
          }
        }

        results.push({
          liftId: lift.id,
          liftName: lift.name,
          color: lift.color,
          data: Array.from(grouped.values()).map((g) => ({
            label: `B${g.blockNum} W${g.weekIndex + 1}${runSuffix(g.cycle)}`,
            e1rm: g.bestE1rm,
            blockNum: g.blockNum,
            weekIndex: g.weekIndex,
            startedAt: g.startedAt,
            cycle: g.cycle,
          })),
        })
      }

      if (request.isCurrent()) setAllLiftsData(results)
    } catch (err) {
      if (request.isCurrent()) setOverlayError(err instanceof Error ? err.message : 'Unable to load lift overlay')
    } finally {
      if (request.isCurrent()) setOverlayLoading(false)
    }
  }, [programId])

  const deleteSetLog = useCallback(
    async (setLogId: string) => {
      try {
        // Serialize with queued set writes so an in-flight save cannot recreate
        // the row after deletion.
        await flushWorkoutWrites().catch(() => {})
        await withWriteLock(async () => {
          const db = await getDb()
          await db.execute(`DELETE FROM set_logs WHERE id = ?`, [setLogId])
        })
        // A completed delete must not switch back to an older selection.
        if (selectedExerciseId && selected.current === selectedExerciseId) {
          await loadExerciseHistory(selectedExerciseId)
        }
      } catch (err) {
        if (selected.current === selectedExerciseId) setError(err instanceof Error ? err.message : 'Unable to delete set')
      }
    },
    [selectedExerciseId, loadExerciseHistory],
  )

  return {
    selectedExerciseId,
    e1rmData,
    volumeData,
    setLogHistory,
    stats,
    allLiftsData,
    loading,
    error,
    overlayLoading,
    overlayError,
    loadExerciseHistory,
    loadAllLiftsOverlay,
    deleteSetLog,
  }
}
