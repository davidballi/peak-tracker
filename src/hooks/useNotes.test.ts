// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
const tx = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
const transactions = vi.hoisted(() => {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    reset() { tail = Promise.resolve() },
    run<T>(fn: () => Promise<T>): Promise<T> {
      const result = tail.then(fn)
      tail = result.catch(() => undefined)
      return result
    },
  }
})

vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withTransaction: <T,>(fn: (connection: typeof tx) => Promise<T>) => transactions.run(() => fn(tx)),
}))

import { useNotes } from './useNotes'
import type { UseNotesResult } from './useNotes'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

let root: Root
let host: HTMLDivElement
let latest: UseNotesResult

function HookHost({ workoutLogId }: { workoutLogId: string | null }) {
  latest = useNotes(workoutLogId)
  return null
}

async function render(workoutLogId: string | null) {
  await act(async () => {
    root.render(h(HookHost, { workoutLogId }))
  })
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  transactions.reset()
  db.select.mockReset().mockResolvedValue([])
  db.execute.mockReset().mockResolvedValue({})
  tx.select.mockReset().mockResolvedValue([])
  tx.execute.mockReset().mockResolvedValue({})
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe('useNotes workout scoping and loading', () => {
  it('ignores a previous workout load that resolves after the current workout', async () => {
    const old = deferred<unknown[]>()
    db.select.mockImplementation(async (_sql: string, params: string[]) => {
      if (params[0] === 'workout-a') return old.promise
      return [{ id: 'note-b', exercise_id: null, note: 'Current workout' }]
    })

    await render('workout-a')
    expect(latest.loading).toBe(true)
    await render('workout-b')
    expect(latest.workoutNote).toBe('Current workout')
    expect(latest.loading).toBe(false)

    old.resolve([{ id: 'note-a', exercise_id: null, note: 'Stale workout' }])
    await act(async () => { await old.promise })

    expect(latest.workoutNote).toBe('Current workout')
    expect(latest.error).toBeNull()
  })

  it('ignores a previous workout load failure and surfaces only current errors', async () => {
    const old = deferred<unknown[]>()
    db.select.mockReturnValueOnce(old.promise).mockResolvedValueOnce([
      { id: 'note-b', exercise_id: null, note: 'Current workout' },
    ])

    await render('workout-a')
    await render('workout-b')
    old.reject(new Error('Old workout unavailable'))
    await act(async () => { await old.promise.catch(() => undefined) })

    expect(latest.workoutNote).toBe('Current workout')
    expect(latest.error).toBeNull()
    expect(latest.loading).toBe(false)
  })

  it('reports load failures and retries through reload', async () => {
    db.select
      .mockRejectedValueOnce(new Error('Notes read failed'))
      .mockResolvedValueOnce([{ id: 'note-a', exercise_id: null, note: 'Recovered' }])

    await render('workout-a')
    expect(latest.loading).toBe(false)
    expect(latest.error).toBe('Notes read failed')
    expect(latest.workoutNote).toBe('')

    await act(async () => { await latest.reload() })
    expect(latest.error).toBeNull()
    expect(latest.workoutNote).toBe('Recovered')
  })

  it('ignores a reload closure from a workout that is no longer active', async () => {
    db.select.mockResolvedValueOnce([{ id: 'note-a', exercise_id: null, note: 'Workout A' }])
    await render('workout-a')
    const staleReload = latest.reload

    db.select.mockResolvedValueOnce([{ id: 'note-b', exercise_id: null, note: 'Workout B' }])
    await render('workout-b')
    await act(async () => { await staleReload() })

    expect(latest.workoutNote).toBe('Workout B')
    expect(latest.exerciseNotes).toEqual({})
    expect(latest.loading).toBe(false)
    expect(latest.error).toBeNull()
  })
})

describe('useNotes transactional saves', () => {
  beforeEach(async () => {
    db.select.mockResolvedValue([
      { id: 'workout-note-id', exercise_id: null, note: 'Old workout note' },
      { id: 'exercise-note-id', exercise_id: 'lift', note: 'Old exercise note' },
    ])
    tx.select.mockImplementation(async (sql: string) => [
      { id: sql.includes('exercise_id IS NULL') ? 'workout-note-id' : 'exercise-note-id' },
    ])
    await render('workout-a')
  })

  it('updates exercise notes by id within the captured workout', async () => {
    await act(async () => { await latest.saveExerciseNote('lift', '  New exercise note  ') })

    expect(tx.select).toHaveBeenCalledWith(
      expect.stringContaining('workout_log_id = ? AND exercise_id = ?'),
      ['workout-a', 'lift'],
    )
    expect(tx.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE id = ? AND workout_log_id = ?'),
      ['New exercise note', 'exercise-note-id', 'workout-a'],
    )
    expect(db.execute).not.toHaveBeenCalled()
    expect(latest.exerciseNotes).toEqual({ lift: 'New exercise note' })
  })

  it('updates and deletes workout note ids within the captured workout', async () => {
    await act(async () => { await latest.saveWorkoutNote('  New workout note  ') })

    expect(tx.select).toHaveBeenCalledWith(
      expect.stringContaining('workout_log_id = ? AND exercise_id IS NULL'),
      ['workout-a'],
    )
    expect(tx.execute).toHaveBeenLastCalledWith(
      expect.stringContaining('WHERE id = ? AND workout_log_id = ?'),
      ['New workout note', 'workout-note-id', 'workout-a'],
    )
    expect(latest.workoutNote).toBe('New workout note')

    await act(async () => { await latest.saveWorkoutNote('') })
    expect(tx.execute).toHaveBeenLastCalledWith(
      expect.stringContaining('DELETE FROM exercise_notes WHERE id = ? AND workout_log_id = ?'),
      ['workout-note-id', 'workout-a'],
    )
    expect(latest.workoutNote).toBe('')
  })

  it('serializes concurrent first saves so only one row is inserted', async () => {
    const rows: Array<{ id: string; note: string }> = []
    tx.select.mockImplementation(async () => rows.map((row) => ({ id: row.id })))
    tx.execute.mockImplementation(async (sql: string, params: string[]) => {
      if (sql.startsWith('INSERT')) rows.push({ id: params[0], note: params[3] })
      else rows[0].note = params[0]
      return {}
    })

    await act(async () => {
      await Promise.all([
        latest.saveWorkoutNote('First save'),
        latest.saveWorkoutNote('Second save'),
      ])
    })

    const inserts = tx.execute.mock.calls.filter(([sql]) => sql.startsWith('INSERT'))
    expect(inserts).toHaveLength(1)
    expect(rows).toEqual([{ id: inserts[0][1][0], note: 'Second save' }])
    expect(latest.workoutNote).toBe('Second save')
  })

  it('does not publish a save result into a different active workout', async () => {
    const saveFromA = latest.saveWorkoutNote
    db.select.mockResolvedValue([{ id: 'note-b', exercise_id: null, note: 'Workout B' }])
    await render('workout-b')

    await act(async () => { await saveFromA('Late A note') })

    expect(tx.select).toHaveBeenLastCalledWith(expect.any(String), ['workout-a'])
    expect(latest.workoutNote).toBe('Workout B')
    expect(latest.exerciseNotes).toEqual({})
  })

  it('propagates save failures without publishing the rejected note', async () => {
    tx.execute.mockRejectedValueOnce(new Error('Write failed'))

    await expect(latest.saveWorkoutNote('Rejected note')).rejects.toThrow('Write failed')

    expect(latest.workoutNote).toBe('Old workout note')
    expect(latest.exerciseNotes).toEqual({ lift: 'Old exercise note' })
  })
})