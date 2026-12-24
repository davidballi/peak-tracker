export interface ImportSet {
  weight: number
  reps: number
}

export interface ImportExercise {
  name: string
  sets: ImportSet[]
}

export interface ImportWorkout {
  block: number
  week: number
  day: number
  exercises: ImportExercise[]
}

/**
 * Deduplicate exercises within a single workout (merge sets for same-name exercises).
 */
export function dedupeExercises(exercises: ImportExercise[]): ImportExercise[] {
  const map = new Map<string, ImportExercise>()
  for (const ex of exercises) {
    const existing = map.get(ex.name)
    if (existing) {
      existing.sets.push(...ex.sets)
    } else {
      map.set(ex.name, { name: ex.name, sets: [...ex.sets] })
    }
  }
  return Array.from(map.values())
}

/**
 * Merge duplicate (block, week, day) sessions and deduplicate exercises within each.
 */
export function mergeWorkouts(data: ImportWorkout[]): ImportWorkout[] {
  const map = new Map<string, ImportWorkout>()
  for (const w of data) {
    const key = `${w.block}_${w.week}_${w.day}`
    const existing = map.get(key)
    if (existing) {
      for (const ex of w.exercises) {
        const match = existing.exercises.find((e) => e.name === ex.name)
        if (match) {
          match.sets.push(...ex.sets)
        } else {
          existing.exercises.push({ name: ex.name, sets: [...ex.sets] })
        }
      }
    } else {
      map.set(key, {
        block: w.block,
        week: w.week,
        day: w.day,
        exercises: dedupeExercises(w.exercises),
      })
    }
  }
  return Array.from(map.values())
}
