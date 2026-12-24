import type { GeneratedExercise } from '../../lib/program-generator'
import type { ExerciseFormData } from '../programs/ExerciseEditor'
import { v4 as uuid } from 'uuid'
import type { WeightUnit } from '../../lib/calc'
import { displayWeight } from '../../lib/units'
import { exerciseSlug } from '../../lib/exercise-library'

export interface TaggedExercise {
  exercise: GeneratedExercise
  uid: string
}

/** Match object identity, not names: duplicate exercises are separate cards. */
export function tagExercises(exercises: GeneratedExercise[], previous: TaggedExercise[] = []): TaggedExercise[] {
  const used = new Set<string>()
  return exercises.map((exercise) => {
    const existing = previous.find((entry) => entry.exercise === exercise && !used.has(entry.uid))
    const entry = existing ?? { exercise, uid: uuid() }
    used.add(entry.uid)
    return entry
  })
}

export function exerciseToFormData(ex: GeneratedExercise): ExerciseFormData {
  return {
    name: ex.name,
    category: ex.category,
    sets: ex.isWave ? 3 : ex.sets,
    reps: ex.isWave ? 5 : ex.reps,
    defaultWeight: ex.defaultWeight,
    note: ex.note,
    isWave: ex.isWave,
    baseMax: ex.baseMax,
  }
}

export function formDataToExercise(formData: ExerciseFormData, existingKey?: string): GeneratedExercise {
  return {
    name: formData.name,
    key: existingKey ?? exerciseSlug(formData.name),
    category: formData.category,
    sets: formData.isWave ? 0 : formData.sets,
    reps: formData.isWave ? 0 : formData.reps,
    defaultWeight: formData.isWave ? 0 : formData.defaultWeight,
    note: formData.note,
    isWave: formData.isWave,
    baseMax: formData.baseMax,
  }
}

export function exerciseSummary(ex: GeneratedExercise, unit: WeightUnit): string {
  if (ex.isWave) {
    return `Wave \u00b7 TM: ${displayWeight(ex.baseMax, unit)} ${unit}`
  }
  const weightStr = ex.defaultWeight > 0 ? ` @ ${displayWeight(ex.defaultWeight, unit)} ${unit}` : ''
  return `${ex.sets}\u00d7${ex.reps}${weightStr}`
}
