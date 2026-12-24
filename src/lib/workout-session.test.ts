import { describe, expect, it, vi } from 'vitest'
import { createWorkoutSession } from './workout-session'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('workout session persistence', () => {
  it('unlocks an erased draft and deletes its original ID after earlier writes finish', async () => {
    const gate = deferred<void>()
    const save = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'workout', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'reps', '')
    expect(save).not.toHaveBeenCalled()
    session.edit('lift', 0, 'weight', '0')
    const id = session.getSnapshot().logs.lift_0.id
    session.edit('lift', 0, 'reps', '8')
    session.edit('lift', 0, 'reps', '')
    expect(session.getSnapshot().logs.lift_0).toMatchObject({ weight: 0, reps: null })
    session.edit('lift', 0, 'weight', '')
    expect(session.getSnapshot().logs).toEqual({})
    gate.resolve()
    await session.flush()
    expect(save.mock.calls.map(([, row, remove]) => [row.id, remove]))
      .toEqual([[id, false], [id, false], [id, false], [id, true]])
  })

  it('disposes before database replacement, waits for in-flight writes and drops failed/queued snapshots', async () => {
    const gate = deferred<void>()
    const save = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'old-db', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'weight', '100')
    session.edit('lift', 0, 'weight', '200')
    const replaced = vi.fn()
    const disposing = session.dispose().then(replaced)
    await Promise.resolve()
    expect(replaced).not.toHaveBeenCalled()
    gate.resolve()
    await disposing
    await session.retry()
    session.edit('lift', 0, 'weight', '300')
    expect(save).toHaveBeenCalledTimes(1)
    expect(session.getSnapshot().logs).toEqual({})
    await expect(session.flush()).rejects.toThrow('no longer active')
  })

  it('never retries failed edits after deliberate database replacement', async () => {
    const save = vi.fn().mockRejectedValue(new Error('Old database failed'))
    const session = createWorkoutSession(async () => ({ id: 'old-db', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'weight', '100')
    await expect(session.flush()).rejects.toThrow('Old database failed')
    await session.dispose()
    await session.retry()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('waits for an in-flight load during disposal and never publishes its stale result', async () => {
    const gate = deferred<{ id: string; logs: {} }>()
    const read = vi.fn(() => gate.promise)
    const session = createWorkoutSession(read, vi.fn())
    const loading = session.load()
    await Promise.resolve()
    await Promise.resolve()
    const disposed = session.dispose()
    gate.resolve({ id: 'discarded', logs: {} })
    await Promise.all([loading, disposed])
    expect(session.getSnapshot().id).toBeNull()
    await session.load()
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('does not start a later write or finish flush until the earlier write settles', async () => {
    const gate = deferred<void>()
    const save = vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'reps', '5')
    session.toggle('lift', 0, 125, 8)
    const progressed = vi.fn()
    const flushing = session.flush().then(progressed)
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(1)
    expect(progressed).not.toHaveBeenCalled()
    gate.resolve()
    await flushing
    expect(save.mock.calls[1][1]).toMatchObject({ weight: 125, reps: 5, isCompleted: true })
    expect(progressed).toHaveBeenCalledOnce()
  })

  it('does not publish an older successful load over a newer session result', async () => {
    const old = deferred<{ id: string; logs: {} }>()
    const read = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce({ id: 'new', logs: {} })
    const session = createWorkoutSession(read, vi.fn())
    const first = session.load()
    await session.load()
    old.resolve({ id: 'old', logs: {} })
    await first
    expect(session.getSnapshot().id).toBe('new')
  })

  it('ignores editing while loading and preserves state when uncompleting a set', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    session.edit('lift', 0, 'weight', '200')
    expect(session.getSnapshot().logs).toEqual({})
    await session.load()
    session.toggle('lift', 0, 100, 5)
    session.toggle('lift', 0, 200, 10)
    await session.flush()
    expect(session.getSnapshot().logs.lift_0).toMatchObject({ weight: 100, reps: 5, isCompleted: false })
    session.clear('absent', 0)
    expect(save).toHaveBeenCalledTimes(2)
  })
  it('keeps queued snapshots bound to their session after switching/unsubscribing', async () => {
    const gate = deferred<void>()
    const save = vi.fn(async () => { await gate.promise })
    const a = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    const b = createWorkoutSession(async () => ({ id: 'b', logs: {} }), save)
    await a.load()
    const unsubscribe = a.subscribe(vi.fn())
    a.edit('lift', 0, 'weight', '100')
    a.edit('lift', 0, 'reps', '5')
    unsubscribe()
    await b.load()
    b.edit('lift', 0, 'weight', '200')
    gate.resolve()
    await Promise.all([a.flush(), b.flush()])
    const writes = save.mock.calls as unknown as [string, { weight: number; reps: number | null }][]
    expect(writes.filter(([id]) => id === 'a').map(([, row]) => [row.weight, row.reps])).toEqual([[100, null], [100, 5]])
    expect(writes.filter(([id]) => id === 'b').map(([, row]) => row.weight)).toEqual([200])
  })

  it('serializes edit, complete and clear, filling only missing defaults', async () => {
    const save = vi.fn(async () => {})
    const session = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'weight', '0')
    session.toggle('lift', 0, 100, 5)
    expect(session.getSnapshot().logs.lift_0).toMatchObject({ weight: 0, reps: 5, isCompleted: true })
    session.clear('lift', 0)
    await session.flush()
    expect(save.mock.calls).toHaveLength(3)
    expect(save.mock.calls[2]).toEqual(['a', expect.objectContaining({ weight: 0, reps: 5 }), true, expect.any(Number)])
  })

  it('retains the completion time when a failed save is retried the next day', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    await session.load()
    const tapped = Date.parse('2026-02-01T23:59:59Z')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(tapped)
    try {
      session.toggle('lift', 0, 100, 5)
      await expect(session.flush()).rejects.toThrow('disk full')
      clock.mockReturnValue(tapped + 10000)
      await session.retry()
      expect(save.mock.calls[1][3]).toBe(tapped)
    } finally {
      clock.mockRestore()
    }
  })

  it('retains failed writes and retries in order before permitting progression', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    const session = createWorkoutSession(async () => ({ id: 'a', logs: {} }), save)
    await session.load()
    session.edit('lift', 0, 'reps', '4')
    session.edit('lift', 0, 'reps', '6')
    await expect(session.flush()).rejects.toThrow('offline')
    expect(session.getSnapshot().error).toBe('offline')
    await session.retry()
    expect(save.mock.calls.map(([, row]) => row.reps)).toEqual([4, 4, 6])
    expect(session.getSnapshot()).toMatchObject({ error: null, saving: false })
  })

  it('ignores out-of-order load successes and failures and supports retry', async () => {
    const first = deferred<{ id: string; logs: {} }>()
    const second = deferred<{ id: string; logs: {} }>()
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const session = createWorkoutSession(load, vi.fn())
    const old = session.load()
    const current = session.load()
    second.resolve({ id: 'current', logs: {} })
    await current
    first.reject(new Error('stale failure'))
    await old
    expect(session.getSnapshot()).toMatchObject({ id: 'current', error: null, loading: false })
    load.mockRejectedValueOnce(new Error('load failed'))
    await session.load()
    expect(session.getSnapshot()).toMatchObject({ loading: false, error: 'load failed' })
    load.mockResolvedValueOnce({ id: 'retry', logs: {} })
    await session.retry()
    expect(session.getSnapshot()).toMatchObject({ id: 'retry', error: null })
  })
})
