import { MAX_REPS, MAX_WEIGHT, type WeightUnit } from './calc'
import { displayWeight } from './units'

export const MAX_SETS = 50

interface ExerciseBoundInput {
  sets: number
  reps: number
  defaultWeight: number
  baseMax: number
  isWave: boolean
}

/**
 * Canonical-lb validation shared by every create/edit path (wizard and
 * ProgramBuilder). Returns a user-facing error, or null when valid.
 */
export function validateExerciseBounds(input: ExerciseBoundInput, unit: WeightUnit = 'lb'): string | null {
  if (input.isWave) return trainingMaxError(input.baseMax, unit)
  return prescriptionError(input.sets, input.reps, input.defaultWeight, unit)
}

export function trainingMaxError(value: number, unit: WeightUnit = 'lb') {
  return Number.isFinite(value) && value > 0 && value <= MAX_WEIGHT
    ? null : `Training max must be greater than 0 and at most ${displayWeight(MAX_WEIGHT, unit)} ${unit}.`
}

export function prescriptionError(sets: number, reps: number, weight: number, unit: WeightUnit = 'lb') {
  if (!Number.isSafeInteger(sets) || sets < 1 || sets > MAX_SETS) {
    return `Sets must be a whole number between 1 and ${MAX_SETS}.`
  }
  if (!Number.isSafeInteger(reps) || reps < 1 || reps > MAX_REPS) {
    return `Reps must be a whole number between 1 and ${MAX_REPS}.`
  }
  if (!Number.isFinite(weight) || weight < 0 || weight > MAX_WEIGHT) {
    return `Weight must be between 0 and ${displayWeight(MAX_WEIGHT, unit)} ${unit}.`
  }
  return null
}
