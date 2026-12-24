import { useEffect, useMemo, useSyncExternalStore, useCallback } from 'react'
import { v4 as uuid } from 'uuid'
import { getDb, withWriteLock, withTransaction } from '../lib/db'
import { createWorkoutSession, type SetLogState } from '../lib/workout-session'

export type { SetLogState } from '../lib/workout-session'

interface SetLogRow {
  id: string
  exercise_id: string
  set_index: number
  weight: number | null
  reps: number | null
  is_completed: number
}

// Retain pending/failed writes across navigation and remounts, including StrictMode.
const sessions = new Map<string, ReturnType<typeof createWorkoutSession>>()

export async function flushWorkoutWrites() {
  await Promise.all([...sessions.values()].map((session) => session.flush()))
}

/**
 * Only for deliberate reset with workout consumers unmounted. Drain active
 * writes first, but retain failed edits for retry if the reset rolls back.
 * Normal navigation must use flushWorkoutWrites instead.
 */
export async function resetWorkoutSessionCache(reset?: () => Promise<void>) {
  const previous = [...sessions.values()]
  if (reset) {
    await Promise.allSettled(previous.map(session => session.flush()))
    await reset()
  }
  sessions.clear()
  await Promise.all(previous.map((session) => session.dispose()))
}

export function useWorkoutLog(programId: string, dayId: string, blockNum: number, weekIndex: number, cycle: number) {
  const session = useMemo(() => {
    const identity = [programId, dayId, blockNum, weekIndex, cycle]
    const key = JSON.stringify(identity)
    const existing = sessions.get(key)
    if (existing) return existing
    const created = createWorkoutSession(
      () => withTransaction(async (db) => {
        await db.execute(
          `INSERT OR IGNORE INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle) VALUES (?, ?, ?, ?, ?, ?)`,
          [uuid(), ...identity],
        )
        const rows = await db.select<Array<{ id: string; athletic_warmups: 2 | 3 | null }>>(
          `SELECT id, athletic_warmups FROM workout_logs WHERE program_id = ? AND day_id = ? AND block_num = ? AND week_index = ? AND cycle = ?`, identity,
        )
        if (!rows[0]) throw new Error('Unable to load workout')
        const id = rows[0].id
        const sets = await db.select<SetLogRow[]>(
          `SELECT id, exercise_id, set_index, weight, reps, is_completed FROM set_logs WHERE workout_log_id = ?`, [id],
        )
        const logs: Record<string, SetLogState> = {}
        for (const row of sets) {
          logs[`${row.exercise_id}_${row.set_index}`] = {
            id: row.id, exerciseId: row.exercise_id, setIndex: row.set_index,
            weight: row.weight, reps: row.reps, isCompleted: !!row.is_completed,
          }
        }
        return { id, logs, athleticWarmups: rows[0].athletic_warmups }
      }),
      (id, row, remove, loggedAt) => withWriteLock(async () => {
        const db = await getDb()
        if (remove) {
          await db.execute(`DELETE FROM set_logs WHERE id = ? AND workout_log_id = ?`, [row.id, id])
        } else {
          await db.execute(
            `INSERT OR REPLACE INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime(? / 1000, 'unixepoch'))`,
            [row.id, id, row.exerciseId, row.setIndex, row.weight, row.reps, row.isCompleted ? 1 : 0, loggedAt],
          )
        }
      }),
    )
    sessions.set(key, created)
    return created
  }, [programId, dayId, blockNum, weekIndex, cycle])
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  useEffect(() => {
    void session.load()
    // Writes start immediately and deliberately outlive effect cleanup.
  }, [session])

  const getSetLog = useCallback((exerciseId: string, setIndex: number) => snapshot.logs[`${exerciseId}_${setIndex}`], [snapshot.logs])
  const getCompletionPercentage = useCallback((exercises: Array<{ id: string; totalSets: number }>, logs = snapshot.logs) => {
    let total = 0
    let done = 0
    for (const ex of exercises) {
      total += ex.totalSets
      for (let i = 0; i < ex.totalSets; i++) if (logs[`${ex.id}_${i}`]?.isCompleted) done++
    }
    if (!total) return 0
    return done === total ? 100 : Math.min(99, Math.round(done / total * 100))
  }, [snapshot.logs])
  const retry = useCallback(async () => {
    await Promise.all([...sessions.values()].map((item) => item.retry()))
  }, [])

  return {
    workoutLogId: snapshot.loading ? null : snapshot.id,
    athleticWarmups: snapshot.athleticWarmups,
    confirmWarmups: async (count: 2 | 3) => {
      await withTransaction(async db => {
        await db.execute('UPDATE workout_logs SET athletic_warmups = ? WHERE id = ? AND athletic_warmups IS NULL', [count, snapshot.id])
      })
      await session.load()
    },
    setLogs: snapshot.logs,
    loading: snapshot.loading,
    saving: snapshot.saving,
    error: snapshot.error,
    retry,
    flush: flushWorkoutWrites,
    getSetLog,
    upsertSetLog: session.edit,
    toggleComplete: (...args: Parameters<typeof session.toggle>) => {
      session.toggle(...args)
      return session.getSnapshot().logs
    },
    clearSet: session.clear,
    getCompletionPercentage,
  }
}
