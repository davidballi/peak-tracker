import { beforeEach, describe, expect, it, vi } from 'vitest'

// Minimal hook host for exercising async DB orchestration without a DOM dependency.
const host = vi.hoisted(() => ({ values: [] as unknown[], cleanups: [] as (() => void)[] }))
const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
}))
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = host.values.push(initial) - 1
    return [initial, (value: unknown) => {
      host.values[index] = typeof value === 'function' ? value(host.values[index]) : value
    }]
  },
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => (() => void) | void) => {
    const cleanup = effect()
    if (cleanup) host.cleanups.push(cleanup)
  },
}))

import { useHistory } from './useHistory'
import { flushWorkoutWrites } from './useWorkoutLog'

vi.mock('./useWorkoutLog', () => ({
  flushWorkoutWrites: vi.fn(async () => {}),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

beforeEach(() => {
  host.values = []
  host.cleanups = []
  db.select.mockReset().mockResolvedValue([])
})

describe('history query orchestration', () => {
  it('uses key-first 531 main lifts, day-labelled options, and deterministic chronology', async () => {
    db.select.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM exercises e')) {
        return [
          { id: 'squat', name: 'Low Bar Squat', exerciseKey: '531_squat', lastLogged: '2026-01-01', dayIndex: 0, dayName: 'Squat Day' },
          { id: 'name', name: 'Back Squat', exerciseKey: 'custom', lastLogged: '2026-05-01', dayIndex: 2, dayName: 'Other Day' },
          { id: 'same-a', name: 'Hanging Leg Raise', exerciseKey: '531_ab1', lastLogged: '', dayIndex: 0, dayName: 'Squat Day' },
          { id: 'same-b', name: 'Hanging Leg Raise', exerciseKey: '531_leg_raise', lastLogged: '', dayIndex: 2, dayName: 'Deadlift Day' },
        ]
      }
      return []
    })
    const history = useHistory('program')
    await history.loadAllLiftsOverlay()
    expect(db.select.mock.calls.find(([sql]) => sql.includes('sl.weight, sl.reps'))?.[1][0]).toBe('squat')
    expect(host.values[5]).toEqual([
      expect.objectContaining({ liftId: 'squat', data: [] }),
    ])
    expect(host.values[4]).toBeNull()
  })

  it('orders all history queries by timestamp with stable block/week/cycle tie-breakers', async () => {
    db.select.mockResolvedValue([])
    await useHistory('program').loadExerciseHistory('exercise')
    await useHistory('program').loadAllLiftsOverlay()
    const queries = db.select.mock.calls.map(([sql]) => sql)
    for (const sql of queries.filter(sql => sql.includes('FROM set_logs'))) {
      if (sql.includes('MIN(wl.started_at)')) {
        expect(sql).toMatch(/MIN\(wl\.started_at\), wl\.block_num, wl\.week_index, wl\.cycle/)
      } else {
        expect(sql).toMatch(/ORDER BY wl\.started_at(?: DESC)?, wl\.block_num(?: DESC)?, wl\.week_index(?: DESC)?, wl\.cycle(?: DESC)?/)
      }
    }
  })

  it('flushes queued workout writes before reading history and before deleting a set', async () => {
    db.select.mockResolvedValue([])
    const history = useHistory('program')
    await history.loadExerciseHistory('exercise')
    expect(flushWorkoutWrites).toHaveBeenCalled()

    await history.deleteSetLog('set')
    expect(vi.mocked(flushWorkoutWrites).mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(db.execute).toHaveBeenCalledWith('DELETE FROM set_logs WHERE id = ?', ['set'])
  })

  it('clears loading when reading fails and retries the selected exercise', async () => {
    db.select.mockRejectedValue(new Error('history unavailable'))
    const history = useHistory('program')
    await history.loadExerciseHistory('exercise')
    expect(host.values[6]).toBe(false)
    expect(host.values[7]).toBe('history unavailable')

    db.select.mockResolvedValue([])
    await history.loadExerciseHistory('exercise')
    expect(host.values[6]).toBe(false)
    expect(host.values[7]).toBeNull()
    expect(host.values[0]).toBe('exercise')
  })
  it('does not publish partial charts if a later query fails', async () => {
    db.select
      .mockResolvedValueOnce([{ block_num: 1, week_index: 0, cycle: 0, weight: 100, reps: 5 }])
      .mockResolvedValueOnce([{ block_num: 1, week_index: 0, cycle: 0, volume: 500 }])
      .mockResolvedValueOnce([{ id: 'set', set_index: 0, weight: 100, reps: 5, is_completed: 1, logged_at: '2026-01-01', block_num: 1, week_index: 0, cycle: 0 }])
      .mockRejectedValueOnce(new Error('Training max query failed'))
    await useHistory('program').loadExerciseHistory('exercise')
    expect(host.values.slice(1, 5)).toEqual([[], [], [], null])
    expect(host.values[6]).toBe(false)
    expect(host.values[7]).toBe('Training max query failed')
  })

  it('isolates overlay loading and ignores its outdated errors', async () => {
    const old = deferred<unknown[]>()
    db.select.mockReturnValueOnce(old.promise)
    const history = useHistory('program')
    const first = history.loadAllLiftsOverlay()
    await history.loadAllLiftsOverlay()
    const latestState = structuredClone(host.values)
    old.reject(new Error('Stale overlay failure'))
    await first
    expect(host.values).toEqual(latestState)
    expect(host.values[8]).toBe(false)
    expect(host.values[9]).toBeNull()
  })

  it('publishes only the latest selection when older queries finish last', async () => {
    const old = deferred<unknown[]>()
    db.select.mockImplementation(async (sql: string, params: string[]) => {
      if (sql.includes('sl.weight, sl.reps')) {
        if (params[0] === 'old') return old.promise
        return [{ block_num: 2, week_index: 0, cycle: 3, weight: 100, reps: 5 }]
      }
      return []
    })
    const history = useHistory('program')
    const first = history.loadExerciseHistory('old')
    const second = history.loadExerciseHistory('new')
    await second
    const latestState = structuredClone(host.values)
    expect(latestState[0]).toBe('new')
    expect(latestState[1]).toEqual([expect.objectContaining({ e1rm: 117, cycle: 3 })])
    old.resolve([{ block_num: 1, week_index: 0, cycle: 0, weight: 300, reps: 5 }])
    await first
    expect(host.values).toEqual(latestState)
  })

  it('ignores stale failures without clearing the latest loading flag', async () => {
    const old = deferred<unknown[]>()
    const latest = deferred<unknown[]>()
    db.select.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
    const history = useHistory('program')
    const first = history.loadExerciseHistory('old')
    const second = history.loadExerciseHistory('new')
    old.reject(new Error('Old failure'))
    await first
    expect(host.values[6]).toBe(true)
    expect(host.values[7]).toBeNull()
    latest.reject(new Error('Latest failure'))
    await second
    expect(host.values[6]).toBe(false)
    expect(host.values[7]).toBe('Latest failure')
    expect(host.values[4]).toBeNull()
  })

  it('does not publish after the program effect is cleaned up', async () => {
    const pending = deferred<unknown[]>()
    db.select.mockReturnValueOnce(pending.promise)
    const history = useHistory('program')
    const request = history.loadExerciseHistory('exercise')
    host.cleanups.forEach((cleanup) => cleanup())
    const before = structuredClone(host.values)
    pending.resolve([])
    await request
    expect(host.values).toEqual(before)
  })
})
