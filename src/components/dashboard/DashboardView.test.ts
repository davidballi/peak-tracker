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
vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: { bodyWeight: 0 } }),
}))

import { DashboardView } from './DashboardView'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  db.select.mockReset()
  db.execute.mockReset()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function render() {
  await act(async () => root.render(createElement(DashboardView, {
    programId: 'p', programName: 'Program', blockNum: 1, currentWeek: 0,
  })))
}

it('shows a retryable error when the dashboard load is rejected', async () => {
  db.select.mockRejectedValue(new Error('database offline'))
  await render()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('database offline')
  const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')
  expect(retry).toBeDefined()

  db.select.mockImplementation(async (sql: string) => {
    if (sql.includes('COUNT(DISTINCT wl.id)')) return [{ cnt: 3 }]
    return []
  })
  await act(async () => retry!.click())
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(host.textContent).toContain('3Logged Sessions')
})

it('does not let an older dashboard request overwrite a newer one', async () => {
  let rejectOld!: (error: Error) => void
  const pending = new Promise<never>((_, reject) => { rejectOld = reject })
  db.select.mockReturnValueOnce(pending)
  await render()

  db.select.mockImplementation(async (sql: string) => {
    if (sql.includes('COUNT(DISTINCT wl.id)')) return [{ cnt: 7 }]
    return []
  })
  await act(async () => {
    root.render(createElement(DashboardView, { programId: 'p2', programName: 'Program', blockNum: 2, currentWeek: 1 }))
  })
  expect(host.textContent).toContain('7Logged Sessions')

  rejectOld(new Error('stale failure'))
  await act(async () => {})
  expect(host.textContent).toContain('7Logged Sessions')
  expect(host.querySelector('[role="alert"]')).toBeNull()
})