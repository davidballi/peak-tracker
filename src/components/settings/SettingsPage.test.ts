// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'
import { parseSettings } from '../../store/settingsStore'

const DEFAULT_SETTINGS = parseSettings({})

const setSetting = vi.fn()
vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: DEFAULT_SETTINGS, setSetting }),
}))
vi.mock('../../hooks/useBodyWeight', () => ({ useBodyWeight: () => ({ history: [], logWeight: vi.fn() }) }))

it('associates each settings switch with its visible label and exposes state and a 44px target', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    act(() => root.render(createElement(SettingsPage, { onClose: vi.fn(), programId: 'program' })))
    const switches = [...host.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
    expect(switches).toHaveLength(2)
    expect(switches.map((button) => button.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(switches.map((button) => document.getElementById(button.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Haptic Feedback', 'Auto-advance Week'])
    switches.forEach((button) => {
      expect(button.className).toContain('min-h-[44px]')
      expect(button.className).toContain('min-w-[44px]')
      expect(button.getAttribute('aria-checked')).toMatch(/^(true|false)$/)
    })
    act(() => switches[0].click())
    expect(setSetting).toHaveBeenCalledWith('haptics_enabled', String(!DEFAULT_SETTINGS.hapticsEnabled))
    act(() => switches[1].click())
    expect(setSetting).toHaveBeenCalledWith('auto_advance_week', String(!DEFAULT_SETTINGS.autoAdvanceWeek))
    DEFAULT_SETTINGS.hapticsEnabled = false
    DEFAULT_SETTINGS.autoAdvanceWeek = true
    act(() => root.render(createElement(SettingsPage, { onClose: vi.fn(), programId: 'program' })))
    expect(switches.map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true'])
  } finally {
    DEFAULT_SETTINGS.hapticsEnabled = true
    DEFAULT_SETTINGS.autoAdvanceWeek = false
    act(() => root.unmount())
    host.remove()
  }
})
