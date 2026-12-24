import type Database from '@tauri-apps/plugin-sql'

export interface HistoryExercise {
  id: string
  name: string
  exerciseKey: string
  lastLogged: string
}

export function loadHistoryExercises(db: Database, programId: string) {
  return db.select<HistoryExercise[]>(
    `SELECT e.id, e.name, e.exercise_key AS exerciseKey,
            COALESCE(MAX(sl.logged_at), '') AS lastLogged
     FROM exercises e
     JOIN days d ON e.day_id = d.id
     LEFT JOIN set_logs sl ON sl.exercise_id = e.id AND sl.is_completed = 1
     WHERE d.program_id = ?
     GROUP BY e.id
     ORDER BY d.day_index, e.exercise_index, e.id`,
    [programId],
  )
}

export interface MainLiftRef {
  id: string
  name: string
}

/**
 * Resolve a MAIN_LIFTS entry to an exercise id: match by exercise_key first
 * (stable across renames like "OHP" → "Overhead Press"), then display name.
 * Prefer the candidate with the most recent set_log so PWA-import duplicates
 * lose to actively-used exercises.
 */
export function findMainLiftExerciseId(exercises: HistoryExercise[], lift: MainLiftRef): string | null {
  let keyed: HistoryExercise | undefined
  let named: HistoryExercise | undefined
  for (const exercise of exercises) {
    if (exercise.exerciseKey === lift.id) {
      if (!keyed || exercise.lastLogged > keyed.lastLogged) keyed = exercise
    } else if (!keyed && exercise.name === lift.name && (!named || exercise.lastLogged > named.lastLogged)) {
      named = exercise
    }
  }
  return keyed?.id ?? named?.id ?? null
}
