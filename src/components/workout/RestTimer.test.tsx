// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RestTimer } from './RestTimer'

const pulse = vi.hoisted(() => vi.fn())
vi.mock('../../lib/haptics', () => ({ hapticMedium: pulse }))

it('keeps the original deadline off screen and finishes only once even after a settings change', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<RestTimer durationSeconds={90} visible />))
    await act(async () => host.querySelector('button')!.click())
    await act(async () => root.render(<RestTimer durationSeconds={30} visible={false} />))
    expect(host.querySelector('button')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(60000) })
    await act(async () => root.render(<RestTimer durationSeconds={30} visible />))
    expect(host.textContent).toBe('00:30')
    await act(async () => { vi.advanceTimersByTime(30000) })
    expect(host.textContent).toBe('Done')
    expect(pulse).toHaveBeenCalledOnce()
    await act(async () => { vi.advanceTimersByTime(3000) })
    await act(async () => host.querySelector('button')!.click())
    expect(host.textContent).toBe('00:30')
  } finally {
    await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
