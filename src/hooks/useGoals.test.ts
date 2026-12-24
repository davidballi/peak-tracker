// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGoals, type GoalWithProgress, type UseGoalsResult } from './useGoals'
import { hapticMedium } from '../lib/haptics'

let sqlite: DatabaseSync
let host: HTMLDivElement
let root: Root
let latest: UseGoalsResult
let failReads = false
let failWrites = false
let transactionCalls = 0
let writeLockCalls = 0
let holdNextRead: { promise: Promise<void>; onHold: () => void } | null = null

const db = {
  select: async <T,>(sql: string, params: SQLInputValue[] = []): Promise<T> => {
    if (failReads) throw new Error('Temporary read failure')
    const rows = sqlite.prepare(sql).all(...params) as T
    if (holdNextRead) {
      const gate = holdNextRead
      holdNextRead = null
      gate.onHold()
      await gate.promise
    }
    return rows
  },
  execute: async (sql: string, params: SQLInputValue[] = []) => {
    if (failWrites) throw new Error('Temporary write failure')
    return { rowsAffected: sqlite.prepare(sql).run(...params).changes }
  },
}

vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withTransaction: async (fn: (tx: typeof db) => Promise<unknown>) => {
    transactionCalls++
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      const result = await fn(db)
      sqlite.exec('COMMIT')
      return result
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  },
  withWriteLock: async (fn: () => Promise<unknown>) => {
    writeLockCalls++
    return fn()
  },
}))

vi.mock('../lib/haptics', () => ({ hapticMedium: vi.fn(async () => undefined) }))

// Promise.withResolvers is newer than the app's ES2022 target.
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((yes) => { resolve = yes })
  return { promise, resolve }
}

function Harness() {
  latest = useGoals('p')
  return null
}

async function mount() {
  await act(async () => root.render(createElement(Harness)))
}

function storedAchievement(goalId: string): string | null {
  return sqlite.prepare('SELECT achieved_at FROM strength_goals WHERE id = ?').get(goalId)?.achieved_at as string | null
}

function goal(id = 'g'): GoalWithProgress {
  return latest.goals.find((item) => item.id === id)!
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  sqlite = new DatabaseSync(':memory:')
  for (const name of ['001_initial_schema', '002_security_hardening', '008_archive_exercises', '014_add_block_cycle', '018_workout_layout']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${name}.sql`, 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO programs (id, name) VALUES ('p', 'Program'), ('other', 'Other');
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p', 0, 'Day'), ('od', 'other', 0, 'Other Day');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('e', 'd', 0, 'bench', 'Bench', 'absolute'),
      ('oe', 'od', 0, 'squat', 'Squat', 'absolute');
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle) VALUES
      ('w', 'p', 'd', 1, 0, 0), ('ow', 'other', 'od', 1, 0, 0);
    INSERT INTO strength_goals (id, exercise_id, goal_type, target_value) VALUES ('g', 'e', 'weight', 200);
  `)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  failReads = false
  failWrites = false
  transactionCalls = 0
  writeLockCalls = 0
  holdNextRead = null
  vi.mocked(hapticMedium).mockClear()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  sqlite.close()
  vi.unstubAllGlobals()
})

describe('useGoals loading and recovery', () => {
  it('derives effective achievements from set evidence without writing during load', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    await mount()
    expect(goal()).toMatchObject({
      currentValue: 200,
      progress: 100,
      achievedAt: '2026-06-01 10:00:00',
    })
    expect(storedAchievement('g')).toBeNull()
  })

  it('finishes loading on read failure and retries successfully', async () => {
    failReads = true
    await mount()
    expect(latest.loading).toBe(false)
    expect(latest.error).toContain('Temporary read failure')

    failReads = false
    await act(async () => { await latest.retry() })
    expect(latest.error).toBeNull()
    expect(goal()).toMatchObject({ currentValue: 0, achievedAt: null })
  })

  it('contains reconciliation failures, rolls back, and recovers on retry', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    await mount()
    expect(storedAchievement('g')).toBeNull()

    failWrites = true
    await act(async () => {
      await expect(latest.checkAchievements()).resolves.toEqual([])
    })
    expect(latest.error).toContain('Temporary write failure')
    expect(storedAchievement('g')).toBeNull()

    failWrites = false
    await act(async () => { await latest.retry() })
    expect(latest.error).toBeNull()
    expect(storedAchievement('g')).toBe('2026-06-01 10:00:00')
    expect(hapticMedium).toHaveBeenCalled()
  })

  it('re-dates an edited target to its own first qualifying set and clears an unmet target', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s1', 'w', 'e', 0, 200, 1, 1, '2026-06-01'),
        ('s2', 'w', 'e', 1, 250, 1, 1, '2026-07-01');
    `)
    await mount()
    await act(async () => { await latest.checkAchievements() })
    expect(goal().achievedAt).toBe('2026-06-01')

    await act(async () => { await latest.updateGoal('g', { targetValue: 250 }) })
    expect(goal()).toMatchObject({ targetValue: 250, achievedAt: '2026-07-01', progress: 100 })

    await act(async () => { await latest.updateGoal('g', { targetValue: 300 }) })
    expect(goal()).toMatchObject({ targetValue: 300, achievedAt: null, progress: 83 })
    expect(storedAchievement('g')).toBeNull()
  })

  it('does not let a stale load overwrite a newer reconciliation result', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    await mount()
    const gate = deferred<void>()
    const held = deferred<void>()
    holdNextRead = { promise: gate.promise, onHold: () => held.resolve() }
    let staleLoad!: Promise<void>
    await act(async () => {
      staleLoad = latest.reload()
      await held.promise
    })
    await act(async () => { await latest.checkAchievements() })
    expect(storedAchievement('g')).toBe('2026-06-01 10:00:00')

    gate.resolve()
    await act(async () => { await staleLoad })
    expect(latest.error).toBeNull()
    expect(goal().achievedAt).toBe('2026-06-01 10:00:00')
  })
})

describe('useGoals write scoping and serialization', () => {
  it('uses a transaction for create and update, and a write lock for delete', async () => {
    await mount()
    await act(async () => { await latest.createGoal('e', 'reps', 10, null) })
    expect(transactionCalls).toBeGreaterThanOrEqual(1)
    expect(latest.goals.map((item) => [item.goalType, item.targetValue])).toContainEqual(['reps', 10])

    const created = latest.goals.find((item) => item.goalType === 'reps')!
    await act(async () => { await latest.updateGoal(created.id, { targetValue: 12 }) })
    expect(latest.goals.find((item) => item.id === created.id)?.targetValue).toBe(12)

    await act(async () => { await latest.deleteGoal(created.id) })
    expect(writeLockCalls).toBeGreaterThanOrEqual(1)
    expect(latest.goals.some((item) => item.id === created.id)).toBe(false)
  })

  it('stamps a newly created goal from existing set history rather than creation time', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    await mount()
    await act(async () => { await latest.createGoal('e', 'weight', 200, null) })
    const created = latest.goals.find((item) => item.id !== 'g')!
    expect(created.achievedAt).toBe('2026-06-01 10:00:00')
    expect(storedAchievement(created.id)).toBe('2026-06-01 10:00:00')
  })

  it('does not update or delete another program’s goal', async () => {
    sqlite.exec(`INSERT INTO strength_goals (id, exercise_id, goal_type, target_value) VALUES ('og', 'oe', 'weight', 100);`)
    await mount()

    await act(async () => {
      await expect(latest.updateGoal('og', { targetValue: 150 })).rejects.toThrow('Goal no longer exists')
    })
    await act(async () => { await latest.deleteGoal('og') })

    expect(sqlite.prepare(`SELECT target_value FROM strength_goals WHERE id = 'og'`).get()).toEqual({ target_value: 100 })
  })
})
