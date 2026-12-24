import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ values: [] as unknown[], effects: [] as (() => void)[] }))
const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
const settings = vi.hoisted(() => ({ updateSetting: vi.fn() }))
vi.mock('../lib/db', () => ({
  getDb: async () => db,
  withTransaction: async (fn: (connection: typeof db) => Promise<void>) => {
    await fn(db)
    expect(settings.updateSetting).not.toHaveBeenCalled()
  },
}))
vi.mock('../store/settingsStore', () => ({
  useSettingsStore: Object.assign(() => 'kg', { getState: () => settings }),
}))
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = host.values.push(initial) - 1
    return [initial, (value: unknown) => { host.values[index] = value }]
  },
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (effect: () => void) => { host.effects.push(effect) },
}))

import { useBodyWeight } from './useBodyWeight'

beforeEach(() => {
  host.values = []
  host.effects = []
  db.select.mockReset().mockResolvedValue([])
  db.execute.mockReset().mockResolvedValue({})
  settings.updateSetting.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('body weight persistence and loading', () => {
  it('finishes loading on failure and clears the error on successful retry', async () => {
    const bodyWeight = useBodyWeight()
    db.select.mockRejectedValueOnce(new Error('Read failed'))
    await bodyWeight.reload()
    expect(host.values).toEqual([[], false, 'Read failed'])
    db.select.mockResolvedValueOnce([{ id: 'bw', weight: 80, unit: 'kg', logged_at: '2026-06-01' }])
    await bodyWeight.reload()
    expect(host.values).toEqual([[{ id: 'bw', weight: 80, unit: 'kg', loggedAt: '2026-06-01' }], false, null])
  })

  it('stores entered units while keeping settings in canonical pounds', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-02T01:00:00Z'))
    await useBodyWeight().logWeight(100, 'kg')
    expect(db.execute.mock.calls[0][1]).toEqual([expect.any(String), 100, 'kg', '2026-06-01'])
    const pounds = Number(db.execute.mock.calls[1][1][0])
    expect(pounds).toBeCloseTo(220.462262, 5)
    expect(settings.updateSetting).toHaveBeenCalledWith('body_weight', String(pounds))
  })

  it('propagates save failures and does not publish settings before successful persistence', async () => {
    db.execute.mockRejectedValueOnce(new Error('Write failed'))
    await expect(useBodyWeight().logWeight(80, 'kg')).rejects.toThrow('Write failed')
    expect(settings.updateSetting).not.toHaveBeenCalled()
    expect(host.values[2]).toBe('Write failed')
  })

  it('rejects non-finite and non-positive measurements before any write', async () => {
    const bodyWeight = useBodyWeight()
    for (const value of [0, -1, NaN, Infinity]) {
      await expect(bodyWeight.logWeight(value, 'kg')).rejects.toThrow('positive body weight')
    }
    expect(db.execute).not.toHaveBeenCalled()
  })
})
