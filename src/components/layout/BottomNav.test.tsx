// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/appStore'
import { BottomNav } from './BottomNav'

const flush = vi.hoisted(() => vi.fn())
vi.mock('../../hooks/useWorkoutLog', () => ({ flushWorkoutWrites: flush }))

it('does not open stale reports while a save is pending or failed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const view = () => useAppStore.getState().currentView
  const before = view()
  useAppStore.getState().setCurrentView('workout')
  let fail!: (error: Error) => void
  flush.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  try {
    await act(async () => root.render(<BottomNav />))
    const history = [...host.querySelectorAll('button')].find(button => button.textContent === 'History')!
    await act(async () => { history.click(); history.click() })
    expect(view()).toBe('workout')
    expect(flush).toHaveBeenCalledOnce()
    await act(async () => fail(new Error('Disk full')))
    expect(view()).toBe('workout')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/save/i)
    await act(async () => history.click())
    expect(view()).toBe('history')
  } finally {
    await act(async () => root.unmount())
    useAppStore.getState().setCurrentView(before)
    vi.unstubAllGlobals()
  }
})
