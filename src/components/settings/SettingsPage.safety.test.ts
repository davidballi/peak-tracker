// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'
import { parseSettings } from '../../store/settingsStore'

const flushWorkoutWrites = vi.hoisted(() => vi.fn())
vi.mock('../../hooks/useWorkoutLog', () => ({ flushWorkoutWrites }))

let settings = parseSettings({})
const setSetting = vi.fn()
const logWeight = vi.fn()
const onReset = vi.fn<() => Promise<void>>()
const buildCsvString = vi.fn()
const buildJsonBackup = vi.fn()
const shareFile = vi.fn()
vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings, setSetting, saveError: null }),
}))
vi.mock('../../hooks/useBodyWeight', () => ({
  useBodyWeight: () => ({ history: [], logWeight }),
}))
vi.mock('../../lib/export', () => ({
  buildCsvString: () => buildCsvString(),
  buildJsonBackup: () => buildJsonBackup(),
  shareFile: () => shareFile(),
}))

let host: HTMLDivElement
let root: Root
function render() {
  act(() => root.render(h(SettingsPage, { onClose: vi.fn(), programId: 'program', onReset })))
}
function button(label: string) {
  const result = [...document.querySelectorAll('button')]
    .find(item => item.textContent?.trim() === label || item.getAttribute('aria-label') === label)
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
  flushWorkoutWrites.mockResolvedValue(undefined)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  settings = parseSettings({})
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('unit-specific plate settings', () => {
  it('shows metric bar and plate denominations and saves kg directly', () => {
    settings = parseSettings({ unit_system: 'kg' })
    render()
    expect(button('20 kg')).toBeTruthy()
    for (const plate of ['25 kg', '20 kg', '15 kg', '10 kg', '5 kg', '2.5 kg', '1.25 kg']) {
      expect(button(plate)).toBeTruthy()
    }
    expect(host.textContent).not.toContain('20.41 kg')

    act(() => button('20 kg').click())
    enter('21')
    act(() => button('Done').click())
    expect(setSetting).not.toHaveBeenCalledWith('bar_weight', expect.anything())
    expect(setSetting).toHaveBeenCalledWith('bar_weight_kg', '21')

    act(() => button('25 kg').click())
    expect(setSetting).toHaveBeenCalledWith('available_plates_kg', '[20,15,10,5,2.5,1.25]')
  })

  it('keeps pound plate settings separate from metric settings', () => {
    settings = parseSettings({
      unit_system: 'lb',
      bar_weight: '45',
      available_plates: '[45,25,10]',
      bar_weight_kg: '20',
      available_plates_kg: '[20,10,5]',
    })
    render()
    act(() => button('45 lb').click())
    enter('35')
    act(() => button('Done').click())
    expect(setSetting).toHaveBeenCalledWith('bar_weight', '35')
    expect(setSetting).not.toHaveBeenCalledWith('bar_weight_kg', expect.anything())
    act(() => button('25 lb').click())
    expect(setSetting).toHaveBeenCalledWith('available_plates', '[45,10]')
  })

  it('does not rewrite an unchanged explicit metric bar from its display', () => {
    settings = parseSettings({ unit_system: 'kg', bar_weight_kg: '20' })
    render()
    act(() => button('20 kg').click())
    act(() => button('Done').click())
    expect(setSetting).not.toHaveBeenCalled()
  })
})

describe('export and reset safety', () => {
  it('flushes pending workout writes before exporting', async () => {
    buildCsvString.mockResolvedValue('csv')
    shareFile.mockResolvedValue(undefined)
    render()
    await act(async () => button('Export CSV').click())
    expect(flushWorkoutWrites).toHaveBeenCalledTimes(1)
    expect(buildCsvString).toHaveBeenCalled()
  })

  it('requires explicit confirmation to export saved data after a failed flush', async () => {
    flushWorkoutWrites.mockRejectedValue(new Error('Write failed'))
    buildJsonBackup.mockResolvedValue('{}')
    shareFile.mockResolvedValue(undefined)
    render()
    await act(async () => button('Export JSON').click())
    expect(buildJsonBackup).not.toHaveBeenCalled()
    const dialog = document.querySelector('dialog')!
    expect(dialog.textContent).toMatch(/saved data/i)
    expect(dialog.textContent).toMatch(/could not be saved/i)

    await act(async () => button('Export Saved Data').click())
    expect(buildJsonBackup).toHaveBeenCalled()
    expect(shareFile).toHaveBeenCalled()
  })

  it('does not export when the saved-data warning is cancelled', async () => {
    flushWorkoutWrites.mockRejectedValue(new Error('Write failed'))
    render()
    await act(async () => button('Export CSV').click())
    await act(async () => button('Cancel').click())
    expect(buildCsvString).not.toHaveBeenCalled()
  })

  it('warns that reset discards unsaved workout changes', () => {
    render()
    act(() => button('Reset All Data').click())
    const dialog = document.querySelector('dialog')!
    expect(dialog.textContent).toMatch(/unsaved/i)
    expect(dialog.textContent).toMatch(/discard/i)
  })
})

describe('body weight dialog', () => {
  it('is a labelled modal with a scrollable safe-area sheet', () => {
    settings = parseSettings({ unit_system: 'kg' })
    render()
    act(() => button('Not set').click())
    const dialog = document.querySelector('dialog')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-label')).toBe('Log Body Weight')
    const sheet = dialog.firstElementChild as HTMLElement
    expect(sheet.className).toContain('overflow-y-auto')
    expect(sheet.className).toContain('max-h-full')
    expect(sheet.className).toContain('env(safe-area-inset-bottom)')
  })
})

describe('settings save failures', () => {
  it('keeps an unsuccessful setting change visible as an error', async () => {
    setSetting.mockRejectedValueOnce(new Error('Disk full'))
    render()
    await act(async () => button('kg').click())
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Disk full')
  })
})