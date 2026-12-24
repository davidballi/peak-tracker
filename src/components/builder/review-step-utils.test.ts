import { describe, it, expect } from 'vitest'
import { exerciseToFormData, formDataToExercise, exerciseSummary, tagExercises } from './review-step-utils'
import type { GeneratedExercise } from '../../lib/program-generator'

const waveExercise: GeneratedExercise = {
  name: 'Back Squat',
  key: 'squat',
  category: 'absolute',
  sets: 4,
  reps: 5,
  defaultWeight: 225,
  note: '',
  isWave: true,
  baseMax: 370,
}

const nonWaveExercise: GeneratedExercise = {
  name: 'Incline DB Press',
  key: 'incline_db',
  category: 'acc',
  sets: 3,
  reps: 10,
  defaultWeight: 65,
  note: 'slow eccentric',
  isWave: false,
  baseMax: 0,
}

const bodyweightExercise: GeneratedExercise = {
  name: 'Dips',
  key: 'dips',
  category: 'acc',
  sets: 3,
  reps: 10,
  defaultWeight: 0,
  note: '',
  isWave: false,
  baseMax: 0,
}

describe('review exercise identity', () => {
  it('preserves surviving IDs after deleting a nonfinal exercise', () => {
    const initial = tagExercises([waveExercise, nonWaveExercise, bodyweightExercise])
    const remaining = tagExercises([nonWaveExercise, bodyweightExercise], initial)
    expect(remaining.map((entry) => entry.uid)).toEqual(initial.slice(1).map((entry) => entry.uid))
  })

  it('tracks distinct duplicate exercises through reorder and deletion', () => {
    const duplicate = { ...nonWaveExercise }
    const initial = tagExercises([nonWaveExercise, duplicate, waveExercise])
    const reordered = tagExercises([duplicate, waveExercise, nonWaveExercise], initial)
    expect(reordered.map((entry) => entry.uid)).toEqual([initial[1].uid, initial[2].uid, initial[0].uid])
    expect(tagExercises([duplicate], reordered)[0].uid).toBe(initial[1].uid)
    expect(new Set(initial.map((entry) => entry.uid)).size).toBe(3)
  })

  it('allocates fresh UUIDs for newly added duplicates without stealing existing IDs', () => {
    const initial = tagExercises([nonWaveExercise])
    const next = tagExercises([{ ...nonWaveExercise }, nonWaveExercise], initial)
    expect(next[1].uid).toBe(initial[0].uid)
    expect(next[0].uid).not.toBe(initial[0].uid)
    expect(next[0].uid).toMatch(/^[0-9a-f-]{14}4[0-9a-f-]{21}$/)
  })

  it('never reuses an ID twice even when the same object appears twice', () => {
    const initial = tagExercises([nonWaveExercise, nonWaveExercise])
    expect(initial[0].uid).not.toBe(initial[1].uid)
    expect(tagExercises([nonWaveExercise, nonWaveExercise], initial)).toEqual(initial)
    expect(tagExercises([], initial)).toEqual([])
  })
})

describe('exerciseToFormData', () => {
  it('overrides sets to 3 and reps to 5 for wave exercises', () => {
    const fd = exerciseToFormData(waveExercise)
    expect(fd.sets).toBe(3)
    expect(fd.reps).toBe(5)
    expect(fd.isWave).toBe(true)
    expect(fd.baseMax).toBe(370)
  })

  it('preserves original sets/reps for non-wave exercises', () => {
    const fd = exerciseToFormData(nonWaveExercise)
    expect(fd.sets).toBe(3)
    expect(fd.reps).toBe(10)
    expect(fd.isWave).toBe(false)
  })
})

describe('formDataToExercise', () => {
  it('generates key from name: lowercase + underscores', () => {
    const fd = exerciseToFormData(nonWaveExercise)
    const ex = formDataToExercise(fd)
    expect(ex.key).toBe('incline_db_press')
  })

  it('zeros out sets/reps/defaultWeight for wave exercises', () => {
    const fd = exerciseToFormData(waveExercise)
    const ex = formDataToExercise(fd)
    expect(ex.sets).toBe(0)
    expect(ex.reps).toBe(0)
    expect(ex.defaultWeight).toBe(0)
    expect(ex.isWave).toBe(true)
    expect(ex.baseMax).toBe(370)
  })

  it('preserves sets/reps/defaultWeight for non-wave exercises', () => {
    const fd = exerciseToFormData(nonWaveExercise)
    const ex = formDataToExercise(fd)
    expect(ex.sets).toBe(3)
    expect(ex.reps).toBe(10)
    expect(ex.defaultWeight).toBe(65)
  })
})

describe('exerciseSummary', () => {
  it('labels wave training maxes and converts weights for metric review', () => {
    expect(exerciseSummary(waveExercise, 'lb')).toBe('Wave · TM: 370 lb')
    expect(exerciseSummary(waveExercise, 'kg')).toBe('Wave · TM: 167.83 kg')
    expect(exerciseSummary(nonWaveExercise, 'kg')).toBe('3×10 @ 29.48 kg')
  })

  it('formats non-wave with weight as "{sets}×{reps} @ {weight} lb"', () => {
    expect(exerciseSummary(nonWaveExercise, 'lb')).toBe('3\u00d710 @ 65 lb')
  })

  it('formats bodyweight as "{sets}×{reps}" (no weight)', () => {
    expect(exerciseSummary(bodyweightExercise, 'kg')).toBe('3\u00d710')
  })
})

describe('round-trip', () => {
  it('preserves wave exercise through round-trip', () => {
    const fd = exerciseToFormData(waveExercise)
    const ex = formDataToExercise(fd)
    expect(ex.name).toBe(waveExercise.name)
    expect(ex.isWave).toBe(true)
    expect(ex.baseMax).toBe(waveExercise.baseMax)
  })

  it('preserves non-wave exercise through round-trip', () => {
    const fd = exerciseToFormData(nonWaveExercise)
    const ex = formDataToExercise(fd)
    expect(ex.name).toBe(nonWaveExercise.name)
    expect(ex.sets).toBe(nonWaveExercise.sets)
    expect(ex.reps).toBe(nonWaveExercise.reps)
    expect(ex.defaultWeight).toBe(nonWaveExercise.defaultWeight)
    expect(ex.note).toBe(nonWaveExercise.note)
  })
})
