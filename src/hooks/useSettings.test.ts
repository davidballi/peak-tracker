// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../store/settingsStore'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withWriteLock: async (fn: () => Promise<void>) => fn(),
}))

import { useSettings } from './useSettings'

type Hook = ReturnType<typeof useSettings>
let latest: Hook
let root: Root
let host: HTMLDivElement

function Harness() {
  latest = useSettings()
  return null
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  db.select.mockReset().mockResolvedValue([])
  db.execute.mockReset().mockResolvedValue({ rowsAffected: 1 })
  useSettingsStore.setState({ raw: {}, loaded: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(h(Harness)))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('persists with parameterized SQL and updates the store only after success', async () => {
  await act(async () => { await latest.setSetting('bar_weight_kg', '20') })
  expect(db.execute).toHaveBeenCalledWith(
    'INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)',
    ['bar_weight_kg', '20'],
  )
  expect(useSettingsStore.getState().raw.bar_weight_kg).toBe('20')
  expect(latest.saveError).toBeNull()
})

it('surfaces save failures and leaves the previous setting intact', async () => {
  db.execute.mockRejectedValueOnce(new Error('Disk full'))
  let rejected: unknown
  await act(async () => {
    try { await latest.setSetting('bar_weight_kg', '20') } catch (error) { rejected = error }
  })
  expect(rejected).toBeInstanceOf(Error)
  expect((rejected as Error).message).toBe('Disk full')
  expect(latest.saveError).toContain('Disk full')
  expect(useSettingsStore.getState().raw.bar_weight_kg).toBeUndefined()
})