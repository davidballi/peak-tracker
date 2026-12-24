// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../../lib/db', () => ({
  getDb: async () => db,
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
  withTransaction: (fn: (connection: typeof db) => Promise<unknown>) => fn(db),
}))
vi.mock('../../hooks/useWorkoutLog', () => ({
  flushWorkoutWrites: vi.fn(async () => {}),
}))
vi.mock('../../hooks/useBodyWeight', () => ({
  useBodyWeight: () => ({
    chartData: [], bwStats: null, loading: false, error: null, unit: 'lb', reload: vi.fn(),
  }),
}))

import { HistoryView } from './HistoryView'

let host: HTMLDivElement
let root: Root
const exercises = [
  { id: 'main', name: 'Low Bar Squat', exerciseKey: '531_squat', lastLogged: '2026-06-01', dayIndex: 0, dayName: 'Squat Day' },
  { id: 'custom', name: 'Romanian Deadlift', exerciseKey: 'rdl', lastLogged: '', dayIndex: 0, dayName: 'Squat Day' },
  { id: 'raise-a', name: 'Hanging Leg Raise', exerciseKey: '531_ab1', lastLogged: '', dayIndex: 0, dayName: 'Squat Day' },
  { id: 'raise-b', name: 'Hanging Leg Raise', exerciseKey: '531_leg_raise', lastLogged: '', dayIndex: 2, dayName: 'Deadlift Day' },
]

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  db.select.mockReset().mockImplementation(async (sql: string) => {
    if (sql.includes('FROM exercises e')) return exercises
    return []
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function render() {
  await act(async () => root.render(createElement(HistoryView, { programId: 'p' })))
}

const exerciseSelect = () => host.querySelector<HTMLSelectElement>('select[aria-label="History exercise"]')!

it('returns from BW/All Lifts to the active exercise even when reselecting the same option', async () => {
  await render()
  expect(exerciseSelect().value).toBe('main')

  const custom = [...host.querySelectorAll('button')].find(button => button.textContent === 'All Lifts')!
  await act(async () => custom.click())
  expect(exerciseSelect().value).toBe('')

  await act(async () => {
    const select = exerciseSelect()
    select.value = 'custom'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(exerciseSelect().value).toBe('custom')

  const bw = [...host.querySelectorAll('button')].find(button => button.textContent === 'BW')!
  await act(async () => bw.click())
  expect(exerciseSelect().value).toBe('')

  // The React value resets to "", so selecting the same option again fires.
  await act(async () => {
    const select = exerciseSelect()
    select.value = 'custom'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(exerciseSelect().value).toBe('custom')
})

it('disambiguates duplicate exercise names in the selector with the day', async () => {
  await render()
  const labels = [...exerciseSelect().options].map(option => option.textContent)
  expect(labels).toContain('Hanging Leg Raise (Squat Day)')
  expect(labels).toContain('Hanging Leg Raise (Deadlift Day)')
})