import { describe, it, expect } from 'vitest'
import {
  computeGoalCurrentValue,
  deriveGoalAchievement,
  deriveGoalAchievements,
  firstQualifyingSetAt,
} from './goal-progress'
import { estimatedOneRepMax } from './calc'

describe('computeGoalCurrentValue', () => {
  it('returns 0 for no sets', () => {
    expect(computeGoalCurrentValue('e1rm', [])).toBe(0)
    expect(computeGoalCurrentValue('weight', [])).toBe(0)
    expect(computeGoalCurrentValue('reps', [])).toBe(0)
  })

  it('computes best e1rm across sets', () => {
    const sets = [
      { weight: 100, reps: 5 },
      { weight: 120, reps: 1 },
    ]
    const expected = Math.max(estimatedOneRepMax(100, 5), estimatedOneRepMax(120, 1))
    expect(computeGoalCurrentValue('e1rm', sets)).toBe(expected)
  })

  it('requires both weight and reps for e1rm', () => {
    const sets = [
      { weight: 100, reps: null },
      { weight: null, reps: 5 },
      { weight: 0, reps: 5 },
    ]
    expect(computeGoalCurrentValue('e1rm', sets)).toBe(0)
  })

  it('computes max weight ignoring null and zero', () => {
    const sets = [
      { weight: 225, reps: 5 },
      { weight: null, reps: 3 },
      { weight: 245, reps: null },
      { weight: 0, reps: 1 },
    ]
    expect(computeGoalCurrentValue('weight', sets)).toBe(245)
  })

  it('computes max reps ignoring null and zero', () => {
    const sets = [
      { weight: 100, reps: 8 },
      { weight: null, reps: 12 },
      { weight: 100, reps: null },
      { weight: 100, reps: 0 },
    ]
    expect(computeGoalCurrentValue('reps', sets)).toBe(12)
  })
})

describe('firstQualifyingSetAt', () => {
  it('uses the earliest qualifying completed set, not the first row or the latest lift', () => {
    const sets = [
      { weight: 225, reps: 1, loggedAt: '2026-06-03 08:00:00' },
      { weight: 200, reps: 1, loggedAt: '2026-06-01 08:00:00' },
      { weight: 199, reps: 1, loggedAt: '2026-05-31 08:00:00' },
      { weight: 210, reps: 1, loggedAt: '2026-06-02 08:00:00' },
    ]
    expect(firstQualifyingSetAt('weight', 200, sets)).toBe('2026-06-01 08:00:00')
  })

  it('evaluates e1rm per set before finding the first qualifier', () => {
    const sets = [
      { weight: 200, reps: 5, loggedAt: '2026-06-01' },
      { weight: 225, reps: 2, loggedAt: '2026-06-02' },
    ]
    expect(estimatedOneRepMax(200, 5)).toBeLessThan(240)
    expect(estimatedOneRepMax(225, 2)).toBe(240)
    expect(firstQualifyingSetAt('e1rm', 240, sets)).toBe('2026-06-02')
  })

  it('returns null when no set meets the target', () => {
    expect(firstQualifyingSetAt('reps', 10, [
      { weight: 100, reps: 8, loggedAt: '2026-06-01' },
    ])).toBeNull()
  })
})

describe('deriveGoalAchievement', () => {
  it('uses the first qualifying set timestamp for a new achievement', () => {
    const result = deriveGoalAchievement('weight', 200, null, [
      { weight: 200, reps: 1, loggedAt: '2026-06-01 10:15:00' },
      { weight: 225, reps: 1, loggedAt: '2026-06-02 10:15:00' },
    ])
    expect(result).toEqual({
      currentValue: 225,
      firstQualifyingAt: '2026-06-01 10:15:00',
      achievedAt: '2026-06-01 10:15:00',
    })
  })

  it('preserves an imported achievement while set evidence supports the target', () => {
    const result = deriveGoalAchievement('weight', 200, '2025-12-01T00:00:00.000Z', [
      { weight: 205, reps: 1, loggedAt: '2026-06-01 10:15:00' },
    ])
    expect(result.achievedAt).toBe('2025-12-01T00:00:00.000Z')
    expect(result.firstQualifyingAt).toBe('2026-06-01 10:15:00')
  })

  it('clears an achievement once edits or undo leave no qualifying set', () => {
    const result = deriveGoalAchievement('weight', 200, '2025-12-01', [
      { weight: 199, reps: 1, loggedAt: '2026-06-01' },
    ])
    expect(result).toEqual({ currentValue: 199, firstQualifyingAt: null, achievedAt: null })
  })
})

describe('deriveGoalAchievements', () => {
  const goals = [
    {
      id: 'g',
      exercise_id: 'e',
      goal_type: 'weight' as const,
      target_value: 200,
      achieved_at: null,
      deadline: null,
      created_at: '2026-01-01',
    },
    {
      id: 'imported',
      exercise_id: 'e',
      goal_type: 'weight' as const,
      target_value: 180,
      achieved_at: '2025-01-01',
      deadline: null,
      created_at: '2025-01-01',
    },
    {
      id: 'stale',
      exercise_id: 'e',
      goal_type: 'weight' as const,
      target_value: 300,
      achieved_at: '2025-01-01',
      deadline: null,
      created_at: '2025-01-01',
    },
  ]

  it('reconciles export rows from completed set evidence without mutating the input', () => {
    const sets = [
      { exercise_id: 'e', weight: 500, reps: 1, logged_at: '2026-01-01', is_completed: 0 },
      { exercise_id: 'e', weight: 225, reps: 1, logged_at: '2026-06-02', is_completed: 1 },
      { exercise_id: 'e', weight: 200, reps: 1, logged_at: '2026-06-01', is_completed: 1 },
      { exercise_id: 'other', weight: 999, reps: 1, logged_at: '2026-01-01', is_completed: 1 },
    ]
    const result = deriveGoalAchievements(goals, sets)
    expect(result.find((goal) => goal.id === 'g')).toMatchObject({
      achieved_at: '2026-06-01',
      created_at: '2026-01-01',
    })
    expect(result.find((goal) => goal.id === 'imported')?.achieved_at).toBe('2025-01-01')
    expect(result.find((goal) => goal.id === 'stale')?.achieved_at).toBeNull()
    expect(goals.find((goal) => goal.id === 'g')?.achieved_at).toBeNull()
  })

  it('ignores set rows explicitly marked incomplete and uses completed rows by default', () => {
    const result = deriveGoalAchievements([goals[0]], [
      { exercise_id: 'e', weight: 200, reps: 1, logged_at: '2026-06-01', is_completed: false },
      { exercise_id: 'e', weight: 200, reps: 1, logged_at: '2026-06-02' },
    ])
    expect(result[0].achieved_at).toBe('2026-06-02')
  })
})