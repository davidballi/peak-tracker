import { describe, it, expect } from 'vitest'
import { findMainLiftExerciseId } from './main-lifts'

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
})
