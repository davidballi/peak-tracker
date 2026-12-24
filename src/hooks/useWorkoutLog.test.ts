// @vitest-environment jsdom
import { act, createElement as h, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushWorkoutWrites, resetWorkoutSessionCache, useWorkoutLog } from './useWorkoutLog'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withTransaction: (fn: (connection: typeof db) => Promise<unknown>) => fn(db),
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
}))
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
let root: Root
let container: HTMLDivElement
let latest: ReturnType<typeof useWorkoutLog>
function Harness({ day }: { day: string }) {
  latest = useWorkoutLog('program', day, 1, 0, 0)
  return h('div', null, latest.loading ? 'Loading' : latest.error ?? `${latest.workoutLogId}:${latest.getSetLog('lift', 0)?.weight ?? 'empty'}`)
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  db.select.mockReset().mockImplementation(async (sql: string, params: unknown[]) => (
    sql.includes('FROM workout_logs') ? [{ id: params[1] }] : []
  ))
  db.execute.mockReset().mockResolvedValue({})
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  await resetWorkoutSessionCache()
  container.remove()
})

describe('workout log React lifecycle', () => {
  it('retains unsaved values when reset fails and discards them only after a confirmed reset succeeds', async () => {
    await act(async () => root.render(h(Harness, { day: 'a' })))
    db.execute.mockRejectedValueOnce(new Error('Disk full'))
    await act(async () => latest.upsertSetLog('lift', 0, 'weight', '185'))
    await act(async () => root.render(null))
    const reset = vi.fn().mockRejectedValueOnce(new Error('Reset failed')).mockResolvedValue(undefined)
    await expect(resetWorkoutSessionCache(reset)).rejects.toThrow('Reset failed')
    await expect(flushWorkoutWrites()).rejects.toThrow('Disk full')
    await resetWorkoutSessionCache(reset)
    await flushWorkoutWrites()
    expect(reset).toHaveBeenCalledTimes(2)
    expect(db.execute.mock.calls.filter(([sql]) => sql.includes('INTO set_logs'))).toHaveLength(1)
  })

  it('restores completed rows and clears the saved row in its own workout', async () => {
    db.select.mockImplementation(async (sql: string) => sql.includes('FROM workout_logs') ? [{ id: 'a' }] : [{
      id: 'saved-row', exercise_id: 'lift', set_index: 0, weight: 185, reps: 5, is_completed: 1,
    }])
    await act(async () => root.render(h(Harness, { day: 'a' })))
    expect(container.textContent).toBe('a:185')
    expect(latest.getCompletionPercentage([{ id: 'lift', totalSets: 2 }])).toBe(50)
    await act(async () => {
      latest.clearSet('lift', 0)
      await latest.flush()
    })
    expect(container.textContent).toBe('a:empty')
    expect(latest.getCompletionPercentage([{ id: 'lift', totalSets: 2 }])).toBe(0)
    expect(latest.getCompletionPercentage([])).toBe(0)
    expect(db.execute).toHaveBeenCalledWith('DELETE FROM set_logs WHERE id = ? AND workout_log_id = ?', ['saved-row', 'a'])
  })

  it('persists rapid edits to the original session after identity change and unmount', async () => {
    await act(async () => root.render(h(StrictMode, null, h(Harness, { day: 'a' }))))
    const gate = deferred<void>()
    db.execute.mockImplementation((sql: string) => sql.includes('INTO set_logs') ? gate.promise : Promise.resolve({}))
    const oldSession = latest
    await act(async () => {
      latest.upsertSetLog('lift', 0, 'weight', '100')
      latest.upsertSetLog('lift', 0, 'reps', '5')
      root.render(h(StrictMode, null, h(Harness, { day: 'b' })))
    })
    expect(container.textContent).toBe('b:empty')
    await act(async () => {
      latest.upsertSetLog('lift', 0, 'weight', '200')
      oldSession.toggleComplete('lift', 0, 50, 10)
      root.render(null)
    })
    gate.resolve()
    await flushWorkoutWrites()
    const writes = db.execute.mock.calls.filter(([sql]) => sql.includes('INTO set_logs')).map(([, params]) => params)
    expect(writes.filter((params) => params[1] === 'a').map((params) => params.slice(4, 7))).toEqual([[100, null, 0], [100, 5, 0], [100, 5, 1]])
    expect(writes.filter((params) => params[1] === 'b').map((params) => params.slice(4, 7))).toEqual([[200, null, 0]])
  })

  it('cannot publish an old day load or failure over the active day', async () => {
    const old = deferred<unknown[]>()
    db.select.mockImplementation((sql: string, params: unknown[]) => {
      if (sql.includes('FROM workout_logs')) return Promise.resolve([{ id: params[1] }])
      return params[0] === 'a' ? old.promise : Promise.resolve([])
    })
    await act(async () => root.render(h(Harness, { day: 'a' })))
    expect(container.textContent).toBe('Loading')
    await act(async () => root.render(h(Harness, { day: 'b' })))
    expect(container.textContent).toBe('b:empty')
    await act(async () => old.reject(new Error('Old day failed')))
    expect(container.textContent).toBe('b:empty')
    expect(latest.error).toBeNull()
  })

  it('handles initial loading failure and retries without an unhandled rejection', async () => {
    db.execute.mockRejectedValueOnce(new Error('Database unavailable'))
    await act(async () => root.render(h(Harness, { day: 'a' })))
    expect(container.textContent).toBe('Database unavailable')
    await act(async () => { await latest.retry() })
    expect(container.textContent).toBe('a:empty')
  })
})
