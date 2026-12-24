import { afterEach, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../store/settingsStore'
import { hapticHeavy, hapticLight, hapticMedium } from './haptics'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
afterEach(() => {
  useSettingsStore.getState().setRaw({})
  invoke.mockReset()
})

it('respects preference changes and keeps workout actions usable if the native bridge is unavailable', async () => {
  useSettingsStore.getState().setRaw({ haptics_enabled: 'false' })
  await hapticMedium()
  expect(invoke).not.toHaveBeenCalled()
  useSettingsStore.getState().setRaw({ haptics_enabled: 'true' })
  invoke.mockRejectedValueOnce(new Error('No haptic device'))
  await hapticLight()
  await hapticMedium()
  await hapticHeavy()
  expect(invoke.mock.calls).toEqual(['light', 'medium', 'heavy'].map(style => ['haptic_feedback', { style }]))
})
