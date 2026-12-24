import { describe, expect, it } from 'vitest'
import { MAX_REPS, MAX_WEIGHT } from './calc'
import { validateExerciseBounds } from './exercise-limits'

describe('validateExerciseBounds', () => {
  const base = { sets: 3, reps: 10, defaultWeight: 100, baseMax: 0, isWave: false }

  it('accepts normal standard and wave prescriptions', () => {
    expect(validateExerciseBounds(base)).toBeNull()
    expect(validateExerciseBounds({ ...base, isWave: true, baseMax: 200 })).toBeNull()
  })

  it('rejects persisted-typo set counts that would freeze the workout screen', () => {
    expect(validateExerciseBounds({ ...base, sets: 30000 })).toMatch(/50/)
    expect(validateExerciseBounds({ ...base, sets: 0 })).toMatch(/50/)
    expect(validateExerciseBounds({ ...base, sets: 2.5 })).toMatch(/50/)
  })

  it('rejects oversized reps, weights, and training maxes', () => {
    expect(validateExerciseBounds({ ...base, reps: MAX_REPS + 1 })).toMatch(/100/)
    expect(validateExerciseBounds({ ...base, defaultWeight: MAX_WEIGHT + 1 })).toMatch(/2000/)
    expect(validateExerciseBounds({ ...base, defaultWeight: -1 })).toMatch(/2000/)
    expect(validateExerciseBounds({ ...base, isWave: true, baseMax: MAX_WEIGHT + 1 })).toMatch(/2000/)
    expect(validateExerciseBounds({ ...base, isWave: true, baseMax: 0 })).toMatch(/Training max/)
  })
})