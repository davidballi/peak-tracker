// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'
import { parseSettings } from '../../store/settingsStore'

let settings = parseSettings({})
let saveError: string | null
const setSetting = vi.fn()
let history: { id: string; loggedAt: string; weight: number; unit: string }[]
const logWeight = vi.fn()
const onReset = vi.fn<() => Promise<void>>()
const buildCsvString = vi.fn()
const buildJsonBackup = vi.fn()
const shareFile = vi.fn()
vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings, setSetting, saveError }),
}))
vi.mock('../../hooks/useBodyWeight', () => ({ useBodyWeight: () => ({ history, logWeight }) }))
vi.mock('../../lib/export', () => ({
  buildCsvString: () => buildCsvString(),
  buildJsonBackup: () => buildJsonBackup(),
  shareFile: () => shareFile(),
}))

let host: HTMLDivElement
let root: Root
function render() {
  act(() => root.render(createElement(SettingsPage, { onClose: vi.fn(), programId: 'program', onReset })))
}
function button(label: string) {
  const result = [...document.querySelectorAll('button')].find((item) => item.textContent === label || item.getAttribute('aria-label') === label)
  if (!result) throw new Error(`Missing button: ${label}`)
  return result
}
function enter(value: string) {
  const input = host.querySelector('input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  settings = parseSettings({})
  saveError = null
  history = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('associates settings switches with their visible labels and explains when auto-advance runs', () => {
  render()
  const switches = [...host.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
  expect(switches.map((button) => button.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  expect(switches.map((button) => document.getElementById(button.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Haptic Feedback', 'Auto-advance Week'])
  expect(host.textContent).toMatch(/after completing the final day/i)
  switches.forEach((button) => {
    expect(button.className).toContain('min-h-[44px]')
    expect(button.className).toContain('min-w-[44px]')
  })
  act(() => switches[0].click())
  expect(setSetting).toHaveBeenCalledWith('haptics_enabled', 'false')
  act(() => switches[1].click())
  expect(setSetting).toHaveBeenCalledWith('auto_advance_week', 'true')
  settings = parseSettings({ haptics_enabled: 'false', auto_advance_week: 'true' })
  render()
  expect(switches.map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true'])
})

it('uses kg for bar, increment and plate labels but preserves pounds in settings', () => {
  settings = parseSettings({ unit_system: 'kg', tm_rule_default: 'fixed', bar_weight: '50', tm_increment_default: '6' })
  render()
  act(() => button('22.68 kg').click())
  enter('20')
  act(() => button('Done').click())
  expect(setSetting.mock.calls[0][0]).toBe('bar_weight')
  expect(Number(setSetting.mock.calls[0][1])).toBeCloseTo(44.09246, 2)
  act(() => button('2.72 kg').click())
  enter('2.5')
  act(() => button('Done').click())
  expect(setSetting.mock.calls[1][0]).toBe('tm_increment_default')
  expect(Number(setSetting.mock.calls[1][1])).toBeCloseTo(5.51156, 2)
  act(() => button('20.41 kg').click())
  expect(setSetting).toHaveBeenCalledWith('available_plates', '[35,25,10,5,2.5]')
})

it('does not drift the canonical bar setting when accepting its rounded kg display', () => {
  settings = parseSettings({ unit_system: 'kg', bar_weight: '50' })
  render()
  act(() => button('22.68 kg').click())
  act(() => button('Done').click())
  expect(setSetting).not.toHaveBeenCalled()
})

it('saves percent independently of weight units and describes the Athletic exception', () => {
  settings = parseSettings({ unit_system: 'kg', tm_rule_default: 'percent', tm_increment_default: '10' })
  render()
  expect(host.textContent).toMatch(/Athletic.*manual/i)
  act(() => button('2.5%').click())
  enter('21')
  act(() => button('Done').click())
  expect(setSetting).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/20%/)
  enter('4.5')
  act(() => button('Done').click())
  expect(setSetting).toHaveBeenCalledWith('tm_percent_default', '4.5')
})

it('keeps the body weight sheet and input open when a save fails', async () => {
  settings = parseSettings({ unit_system: 'kg', body_weight: '180' })
  logWeight.mockRejectedValueOnce(new Error('Disk full'))
  render()
  act(() => button('81.65 kg').click())
  enter('80.5')
  await act(async () => button('Log').click())
  expect(logWeight).toHaveBeenCalledWith(80.5, 'kg')
  expect(host.querySelector('input')?.value).toBe('80.5')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Disk full')
})

it('shows previous body weights and the real 5 lb progression step in the selected unit', () => {
  settings = parseSettings({ unit_system: 'kg' })
  history = [{ id: 'one', loggedAt: '2026-02-15', weight: 180, unit: 'lb' }, { id: 'two', loggedAt: '2026-02-14', weight: 81, unit: 'kg' }]
  render()
  expect(host.textContent).toContain('nearest 2.27 kg (5 lb)')
  act(() => button('Not set').click())
  expect(host.textContent).toContain('81.65 kg')
  expect(host.textContent).toContain('81 kg')
  act(() => button('Log').click())
  expect(logWeight).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/positive body weight/i)
})

it('keeps rejected unit changes visible and discards stale drafts after a unit switch', async () => {
  setSetting.mockRejectedValueOnce('Storage full')
  render()
  act(() => button('45 lb').click())
  enter('40')
  await act(async () => button('kg').click())
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Storage full')
  settings = parseSettings({ unit_system: 'kg' })
  render()
  expect(host.querySelector('input')).toBeNull()
  expect(host.textContent).toContain('20.41 kg')
})

it('displays settings persistence errors', () => {
  saveError = 'Could not save settings'
  render()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(saveError)
})

it('reports both backup read errors and share failures with explicit scope and units', async () => {
  buildCsvString.mockRejectedValueOnce(new DOMException('Read interrupted', 'AbortError'))
  buildJsonBackup.mockResolvedValueOnce('{}')
  shareFile.mockRejectedValueOnce(new Error('Sharing unavailable'))
  render()
  expect(host.textContent).toMatch(/active program/i)
  expect(host.textContent).toMatch(/weights.*lb/i)
  await act(async () => button('Export CSV').click())
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Read interrupted')
  await act(async () => button('Export JSON').click())
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Sharing unavailable')
  expect(button('Export JSON').disabled).toBe(false)
})

it('requires explicit confirmation, blocks repeated reset and reports asynchronous reset failure', async () => {
  onReset.mockRejectedValueOnce(new Error('Reset failed'))
  render()
  act(() => button('Reset All Data').click())
  expect(onReset).not.toHaveBeenCalled()
  const modal = document.querySelector('dialog')!
  expect(modal.textContent).toMatch(/all programs/i)
  expect(modal.textContent).toMatch(/body weight/i)
  expect(modal.textContent).toMatch(/goals/i)
  act(() => button('Reset Everything').click())
  expect(modal.getAttribute('aria-busy')).toBe('true')
  expect(button('Reset Everything').disabled).toBe(true)
  expect(button('Cancel').disabled).toBe(true)
  await act(async () => { await Promise.resolve() })
  expect(modal.textContent).toContain('Reset failed')
  expect(button('Reset Everything').disabled).toBe(false)
})
