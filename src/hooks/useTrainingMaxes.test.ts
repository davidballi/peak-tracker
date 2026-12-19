// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExerciseWithWave } from '../types/program'
import { useTrainingMaxes } from './useTrainingMaxes'

const db = vi.hoisted(() => ({ select: vi.fn() }))
vi.mock('../lib/db', () => ({ getDb: async () => db }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const exercise = (id: string) => ({ id, isWave: true, waveConfig: { baseMax: 100 } }) as ExerciseWithWave
let root: Root
let container: HTMLDivElement
let latest: ReturnType<typeof useTrainingMaxes>
function Harness({ exercises }: { exercises: ExerciseWithWave[] }) {
  latest = useTrainingMaxes(exercises)
  return h('div', null, latest.loading ? 'Loading' : latest.error ?? JSON.stringify(latest.maxes))
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  db.select.mockReset()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('training maxima in React', () => {
  it('shows loading, ignores older successes and clears maxima for an empty program', async () => {
    const old = deferred<Array<{ value: number }>>()
    const current = deferred<Array<{ value: number }>>()
    db.select.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    await act(async () => root.render(h(Harness, { exercises: [exercise('old')] })))
    expect(container.textContent).toBe('Loading')
    await act(async () => root.render(h(Harness, { exercises: [exercise('new')] })))
    await act(async () => current.resolve([{ value: 250 }]))
    expect(container.textContent).toBe('{"new":250}')
    await act(async () => old.resolve([{ value: 900 }]))
    expect(latest.getEffectiveMax('old')).toBe(0)
    expect(latest.getEffectiveMax('new')).toBe(250)
    await act(async () => root.render(h(Harness, { exercises: [] })))
    expect(container.textContent).toBe('{}')
  })

  it('handles initial errors, retries with fallback, and propagates explicit reload errors', async () => {
    db.select.mockRejectedValueOnce(new Error('Cannot load maxima'))
    await act(async () => root.render(h(Harness, { exercises: [exercise('lift')] })))
    expect(container.textContent).toBe('Cannot load maxima')
    db.select.mockResolvedValueOnce([])
    await act(async () => { await latest.retry() })
    expect(latest.getEffectiveMax('lift')).toBe(100)
    db.select.mockRejectedValueOnce(new Error('Reload failed'))
    await act(async () => { await expect(latest.reload()).rejects.toThrow('Reload failed') })
    expect(container.textContent).toBe('Reload failed')
  })

  it('ignores errors from superseded requests and requests resolved after unmount', async () => {
    const old = deferred<Array<{ value: number }>>()
    db.select.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ value: 300 }])
    await act(async () => root.render(h(Harness, { exercises: [exercise('old')] })))
    await act(async () => root.render(h(Harness, { exercises: [exercise('new')] })))
    await act(async () => old.reject(new Error('Obsolete')))
    expect(latest.error).toBeNull()
    expect(latest.getEffectiveMax('new')).toBe(300)
    const final = deferred<Array<{ value: number }>>()
    db.select.mockReturnValueOnce(final.promise)
    await act(async () => root.render(h(Harness, { exercises: [exercise('last')] })))
    await act(async () => root.render(null))
    await act(async () => final.resolve([{ value: 400 }]))
  })
})
