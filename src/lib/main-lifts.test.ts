import { describe, it, expect } from 'vitest'
import { findMainLiftExerciseId, historyExerciseLabel } from './main-lifts'

const BENCH = { id: 'bench', name: 'Bench Press' }

describe('findMainLiftExerciseId', () => {
  const named = { id: 'legacy', exerciseKey: 'custom', name: 'Bench Press', lastLogged: '2026-09-01' }
  const keyed = { id: 'renamed', exerciseKey: 'bench', name: 'Competition bench', lastLogged: '2026-06-01' }

  it('uses the latest key match even when a name-only match was logged more recently', () => {
    const old = { ...keyed, id: 'old', lastLogged: '2026-02-01' }
    expect(findMainLiftExerciseId([named, old, keyed], BENCH)).toBe('renamed')
    expect(findMainLiftExerciseId([keyed, old, named], BENCH)).toBe('renamed')
  })

  it('falls back to the latest name match only when no key matches', () => {
    const old = { ...named, id: 'old', lastLogged: '' }
    expect(findMainLiftExerciseId([old, named], BENCH)).toBe('legacy')
    expect(findMainLiftExerciseId([keyed], { id: 'ohp', name: 'OHP' })).toBeNull()
  })

  it('resolves every renamed Wendler 5/3/1 main lift by its 531 key', () => {
    for (const lift of [
      { id: 'squat', name: 'Back Squat' },
      { id: 'bench', name: 'Bench Press' },
      { id: 'deadlift', name: 'Deadlift' },
      { id: 'ohp', name: 'OHP' },
    ]) {
      const renamed = {
        id: `531-${lift.id}`,
        exerciseKey: `531_${lift.id}`,
        name: `${lift.name} (renamed)`,
        lastLogged: '',
      }
      expect(findMainLiftExerciseId([renamed], lift)).toBe(renamed.id)
    }
  })

  it('resolves a typed Overhead Press after a rename, then falls back to the full name', () => {
    const ohp = { id: 'ohp', name: 'OHP' }
    const byKey = { ...keyed, exerciseKey: 'overhead_press', name: 'Strict Press' }
    const byName = { ...named, name: 'Overhead press' }
    expect(findMainLiftExerciseId([byName, byKey], ohp)).toBe(byKey.id)
    expect(findMainLiftExerciseId([byName], ohp)).toBe(byName.id)
  })

  it('checks both classic 531 and standard keys before any name fallback', () => {
    const renamedClassic = {
      id: '531-squat', exerciseKey: '531_squat', name: 'Low Bar Squat', lastLogged: '2026-01-01',
    }
    const renamedStandard = {
      id: 'squat', exerciseKey: 'squat', name: 'Safety Bar Squat', lastLogged: '2026-06-01',
    }
    const nameOnly = {
      id: 'name', exerciseKey: 'custom', name: 'Back Squat', lastLogged: '2026-09-01',
    }
    expect(findMainLiftExerciseId([nameOnly, renamedClassic, renamedStandard], {
      id: 'squat', name: 'Back Squat',
    })).toBe('squat')
    expect(findMainLiftExerciseId([nameOnly, renamedClassic], {
      id: 'squat', name: 'Back Squat',
    })).toBe('531-squat')
  })
})

describe('historyExerciseLabel', () => {
  it('keeps unique exercise names unchanged', () => {
    const rows = [
      { id: 'a', name: 'Bench Press', exerciseKey: 'bench', lastLogged: '', dayName: 'Push' },
      { id: 'b', name: 'Curl', exerciseKey: 'curl', lastLogged: '', dayName: 'Pull' },
    ]
    expect(historyExerciseLabel(rows[0], rows)).toBe('Bench Press')
  })

  it('adds the day only when another exercise has the same name', () => {
    const rows = [
      { id: 'a', name: 'Hanging Leg Raise', exerciseKey: '531_ab1', lastLogged: '', dayIndex: 0, dayName: 'Squat Day' },
      { id: 'b', name: 'Hanging Leg Raise', exerciseKey: '531_leg_raise', lastLogged: '', dayIndex: 2, dayName: 'Deadlift Day' },
    ]
    expect(historyExerciseLabel(rows[0], rows)).toBe('Hanging Leg Raise (Squat Day)')
    expect(historyExerciseLabel(rows[1], rows)).toBe('Hanging Leg Raise (Deadlift Day)')
  })

  it('falls back to a numbered day when the day name is blank', () => {
    const rows = [
      { id: 'a', name: 'Face Pull', exerciseKey: 'face_pull', lastLogged: '', dayIndex: 0, dayName: '' },
      { id: 'b', name: 'Face Pull', exerciseKey: '531_face_pull', lastLogged: '', dayIndex: 3, dayName: 'OHP Day' },
    ]
    expect(historyExerciseLabel(rows[0], rows)).toBe('Face Pull (Day 1)')
  })
})
