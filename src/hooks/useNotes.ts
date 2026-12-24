import { useEffect, useState, useCallback, useRef } from 'react'
import { v4 as uuid } from 'uuid'
import { getDb, withTransaction } from '../lib/db'
import { createLatestRequest } from '../lib/history-stats'

const MAX_NOTE_LENGTH = 2000

export interface NoteEntry {
  id: string
  note: string
  createdAt: string
  blockNum?: number
  weekIndex?: number
}

interface NotesState {
  workoutId: string | null
  exerciseNotes: Record<string, string>
  workoutNote: string
  loading: boolean
  error: string | null
}

export interface UseNotesResult {
  exerciseNotes: Record<string, string>
  workoutNote: string
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  saveExerciseNote: (exerciseId: string, note: string) => Promise<void>
  saveWorkoutNote: (note: string) => Promise<void>
  getPreviousNotes: (exerciseId: string, limit?: number) => Promise<NoteEntry[]>
  getPreviousWorkoutNotes: (dayId: string, limit?: number) => Promise<NoteEntry[]>
}

const EMPTY_STATE: NotesState = {
  workoutId: null,
  exerciseNotes: {},
  workoutNote: '',
  loading: false,
  error: null,
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

/**
 * Manages workout-level and exercise-level notes.
 * Workout notes are stored as exercise_notes with exercise_id = NULL,
 * linked to the workout_log_id. All reads and writes retain the workout
 * identity they were started for so a late result cannot leak into another
 * workout.
 */
export function useNotes(workoutLogId: string | null): UseNotesResult {
  const [state, setState] = useState<NotesState>(() => ({
    ...EMPTY_STATE,
    workoutId: workoutLogId,
    loading: workoutLogId !== null,
  }))
  const requests = useRef(createLatestRequest())
  const activeWorkout = useRef<string | null>(workoutLogId)
  activeWorkout.current = workoutLogId

  const load = useCallback(async () => {
    const id = workoutLogId
    // A retained callback from an old workout must not invalidate the active load.
    if (id && activeWorkout.current !== id) return
    const request = requests.current.begin()
    if (!id) {
      setState((previous) => previous.workoutId === null ? previous : EMPTY_STATE)
      return
    }

    // Clear the previous workout's notes immediately; late responses from it
    // are rejected by both the request generation and active workout identity.
    setState({
      workoutId: id,
      exerciseNotes: {},
      workoutNote: '',
      loading: true,
      error: null,
    })
    try {
      const db = await getDb()
      const rows = await db.select<Array<{ id: string; exercise_id: string | null; note: string }>>(
        `SELECT id, exercise_id, note FROM exercise_notes WHERE workout_log_id = ? ORDER BY rowid`,
        [id],
      )
      if (!request.isCurrent() || activeWorkout.current !== id) return

      const notes: Record<string, string> = {}
      let note = ''
      for (const row of rows) {
        if (row.exercise_id === null) note = row.note
        else notes[row.exercise_id] = row.note
      }
      setState({ workoutId: id, exerciseNotes: notes, workoutNote: note, loading: false, error: null })
    } catch (cause) {
      if (!request.isCurrent() || activeWorkout.current !== id) return
      setState((previous) => ({
        ...previous,
        loading: false,
        error: errorMessage(cause, 'Unable to load notes'),
      }))
    } finally {
      if (request.isCurrent() && activeWorkout.current === id) {
        setState((previous) => previous.loading ? { ...previous, loading: false } : previous)
      }
    }
  }, [workoutLogId])

  useEffect(() => {
    void load()
    return () => requests.current.invalidate()
  }, [load])

  const saveExerciseNote = useCallback(
    async (exerciseId: string, note: string): Promise<void> => {
      const id = workoutLogId
      if (!id) return
      const trimmed = note.trim().slice(0, MAX_NOTE_LENGTH)

      // Resolve and write in one transaction so simultaneous first saves
      // cannot both observe "missing" and insert duplicate rows.
      await withTransaction(async (db) => {
        const existing = await db.select<Array<{ id: string }>>(
          `SELECT id FROM exercise_notes WHERE workout_log_id = ? AND exercise_id = ? ORDER BY rowid DESC LIMIT 1`,
          [id, exerciseId],
        )
        const existingId = existing[0]?.id ?? null
        if (trimmed) {
          if (existingId) {
            await db.execute(
              `UPDATE exercise_notes SET note = ? WHERE id = ? AND workout_log_id = ?`,
              [trimmed, existingId, id],
            )
          } else {
            await db.execute(
              `INSERT INTO exercise_notes (id, exercise_id, workout_log_id, note) VALUES (?, ?, ?, ?)`,
              [uuid(), exerciseId, id, trimmed],
            )
          }
        } else if (existingId) {
          await db.execute(
            `DELETE FROM exercise_notes WHERE id = ? AND workout_log_id = ?`,
            [existingId, id],
          )
        }
      })

      if (activeWorkout.current !== id) return
      setState((previous) => {
        if (previous.workoutId !== id) return previous
        if (trimmed) {
          return { ...previous, exerciseNotes: { ...previous.exerciseNotes, [exerciseId]: trimmed } }
        }
        const exerciseNotes = { ...previous.exerciseNotes }
        delete exerciseNotes[exerciseId]
        return { ...previous, exerciseNotes }
      })
    },
    [workoutLogId],
  )

  const saveWorkoutNote = useCallback(
    async (note: string): Promise<void> => {
      const id = workoutLogId
      if (!id) return
      const trimmed = note.trim().slice(0, MAX_NOTE_LENGTH)

      await withTransaction(async (db) => {
        const existing = await db.select<Array<{ id: string }>>(
          `SELECT id FROM exercise_notes WHERE workout_log_id = ? AND exercise_id IS NULL ORDER BY rowid DESC LIMIT 1`,
          [id],
        )
        const existingId = existing[0]?.id ?? null
        if (trimmed) {
          if (existingId) {
            await db.execute(
              `UPDATE exercise_notes SET note = ? WHERE id = ? AND workout_log_id = ?`,
              [trimmed, existingId, id],
            )
          } else {
            await db.execute(
              `INSERT INTO exercise_notes (id, exercise_id, workout_log_id, note) VALUES (?, ?, ?, ?)`,
              [uuid(), null, id, trimmed],
            )
          }
        } else if (existingId) {
          await db.execute(
            `DELETE FROM exercise_notes WHERE id = ? AND workout_log_id = ?`,
            [existingId, id],
          )
        }
      })

      if (activeWorkout.current !== id) return
      setState((previous) => previous.workoutId === id
        ? { ...previous, workoutNote: trimmed }
        : previous)
    },
    [workoutLogId],
  )

  const getPreviousNotes = useCallback(
    async (exerciseId: string, limit = 3): Promise<NoteEntry[]> => {
      const id = workoutLogId
      if (!id) return []
      const db = await getDb()
      const rows = await db.select<Array<{
        id: string; note: string; created_at: string; block_num: number; week_index: number
      }>>(
        `SELECT en.id, en.note, en.created_at, wl.block_num, wl.week_index
         FROM exercise_notes en
         JOIN workout_logs wl ON en.workout_log_id = wl.id
         WHERE en.exercise_id = ? AND en.workout_log_id != ?
         ORDER BY wl.started_at DESC
         LIMIT ?`,
        [exerciseId, id, limit],
      )
      return rows.map((row) => ({
        id: row.id,
        note: row.note,
        createdAt: row.created_at,
        blockNum: row.block_num,
        weekIndex: row.week_index,
      }))
    },
    [workoutLogId],
  )

  const getPreviousWorkoutNotes = useCallback(
    async (dayId: string, limit = 3): Promise<NoteEntry[]> => {
      const id = workoutLogId
      if (!id) return []
      const db = await getDb()
      const rows = await db.select<Array<{
        id: string; note: string; created_at: string; block_num: number; week_index: number
      }>>(
        `SELECT en.id, en.note, en.created_at, wl.block_num, wl.week_index
         FROM exercise_notes en
         JOIN workout_logs wl ON en.workout_log_id = wl.id
         WHERE en.exercise_id IS NULL AND wl.day_id = ? AND en.workout_log_id != ?
         ORDER BY wl.started_at DESC
         LIMIT ?`,
        [dayId, id, limit],
      )
      return rows.map((row) => ({
        id: row.id,
        note: row.note,
        createdAt: row.created_at,
        blockNum: row.block_num,
        weekIndex: row.week_index,
      }))
    },
    [workoutLogId],
  )

  const current = state.workoutId === workoutLogId
  return {
    exerciseNotes: current ? state.exerciseNotes : {},
    workoutNote: current ? state.workoutNote : '',
    loading: workoutLogId !== null && (!current || state.loading),
    error: current ? state.error : null,
    reload: load,
    saveExerciseNote,
    saveWorkoutNote,
    getPreviousNotes,
    getPreviousWorkoutNotes,
  }
}