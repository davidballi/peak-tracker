import type Database from '@tauri-apps/plugin-sql'
import { MAIN_LIFTS } from './constants'
import { exerciseSlug, libraryKey } from './exercise-library'

export interface HistoryExercise {
  id: string
  name: string
  exerciseKey: string
  lastLogged: string
  dayIndex?: number
  dayName?: string
}

export function loadHistoryExercises(db: Database, programId: string) {
  return db.select<HistoryExercise[]>(
    `SELECT e.id, e.name, e.exercise_key AS exerciseKey,
            COALESCE(MAX(sl.logged_at), '') AS lastLogged,
            d.day_index AS dayIndex, d.name AS dayName
     FROM exercises e
     JOIN days d ON e.day_id = d.id
     LEFT JOIN set_logs sl ON sl.exercise_id = e.id AND sl.is_completed = 1
     WHERE d.program_id = ?
     GROUP BY e.id, e.name, e.exercise_key, e.exercise_index, d.day_index, d.name
     ORDER BY d.day_index, e.exercise_index, e.id`,
    [programId],
  )
}

/** Display label that keeps identically named exercises on different days distinct. */
export function historyExerciseLabel(
  exercise: Pick<HistoryExercise, 'name' | 'dayIndex' | 'dayName'>,
  all: Pick<HistoryExercise, 'name'>[],
): string {
  if (!all.some((other) => other !== exercise && other.name === exercise.name)) return exercise.name
  const day = exercise.dayName?.trim() || `Day ${(exercise.dayIndex ?? 0) + 1}`
  return `${exercise.name} (${day})`
}

function isMainLiftKey(exerciseKey: string, liftId: string): boolean {
  return libraryKey(exerciseKey) === liftId || exerciseKey === `531_${liftId}`
}

function matchesName(name: string, lift: MainLiftRef) {
  return name === lift.name || libraryKey(exerciseSlug(name)) === lift.id
}

export function mainLiftForExercise(exercise: HistoryExercise) {
  return MAIN_LIFTS.find(lift => isMainLiftKey(exercise.exerciseKey, lift.id))
    ?? MAIN_LIFTS.find(lift => matchesName(exercise.name, lift))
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
    if (isMainLiftKey(exercise.exerciseKey, lift.id)) {
      if (!keyed || exercise.lastLogged > keyed.lastLogged) keyed = exercise
    } else if ((!named || exercise.lastLogged > named.lastLogged) && matchesName(exercise.name, lift)) {
      named = exercise
    }
  }
  // Every key candidate wins over a name-only candidate, even when renamed
  // recently enough to outrank an older keyed exercise.
  return keyed?.id ?? named?.id ?? null
}
