import { useEffect, useState, useCallback, useRef } from 'react'
import { getDb } from '../lib/db'
import type { ExerciseWithWave } from '../types/program'

/** Map of exerciseId → current effective training max */
type TrainingMaxMap = Record<string, number>

export function useTrainingMaxes(exercises: ExerciseWithWave[]) {
  const [state, setState] = useState<{
    source: ExerciseWithWave[] | null
    maxes: TrainingMaxMap
    loading: boolean
    error: string | null
  }>({ source: null, maxes: {}, loading: true, error: null })
  const generation = useRef(0)

  const load = useCallback(async () => {
    const request = ++generation.current
    setState((previous) => ({ ...previous, source: exercises, loading: true, error: null }))
    try {
      const waveExercises = exercises.filter((e) => e.isWave)
      const result: TrainingMaxMap = {}
      const db = waveExercises.length ? await getDb() : null
      for (const ex of waveExercises) {
        // Get the latest training max entry
        const rows = await db!.select<Array<{ value: number }>>(
          `SELECT value FROM training_maxes WHERE exercise_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
          [ex.id],
        )
        if (rows.length > 0) {
          result[ex.id] = rows[0].value
        } else if (ex.waveConfig) {
          result[ex.id] = ex.waveConfig.baseMax
        }
      }
      if (request !== generation.current) return
      setState({ source: exercises, maxes: result, loading: false, error: null })
    } catch (cause) {
      if (request === generation.current) {
        setState((previous) => ({
          ...previous, source: exercises, loading: false,
          error: cause instanceof Error ? cause.message : String(cause),
        }))
      }
      throw cause
    }
  }, [exercises])

  useEffect(() => {
    // Initial failures are rendered; explicit reload callers can await/reject.
    void load().catch(() => {})
    return () => { generation.current++ }
  }, [load])

  const current = state.source === exercises
  const maxes = current ? state.maxes : {}
  const getEffectiveMax = useCallback(
    (exerciseId: string): number => {
      return maxes[exerciseId] ?? 0
    },
    [maxes],
  )

  return {
    maxes,
    getEffectiveMax,
    loading: !current || state.loading,
    error: current ? state.error : null,
    reload: load,
    retry: load,
  }
}
