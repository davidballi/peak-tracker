// @vitest-environment jsdom
import { act, createElement as h, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkoutView } from './WorkoutView'
import { resetWorkoutSessionCache } from '../../hooks/useWorkoutLog'
import type { ExerciseWithWave } from '../../types/program'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../../lib/db', () => ({
  getDb: async () => db,
  withTransaction: (fn: (connection: typeof db) => Promise<unknown>) => fn(db),
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
}))
vi.mock('../../hooks/useSettings', () => ({ useSettings: () => ({ settings: { barWeight: 45, availablePlates: [45, 25, 10, 5, 2.5], restTimerSeconds: 90 } }) }))
vi.mock('../../hooks/useNotes', () => ({ useNotes: () => ({ exerciseNotes: {}, workoutNote: '' }) }))
vi.mock('./RestTimer', () => ({ RestTimer: () => null }))

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((yes) => { resolve = yes })
  return { promise, resolve }
}
const exercise: ExerciseWithWave = {
  id: 'lift', dayId: 'day', exerciseIndex: 0, exerciseKey: 'bench', name: 'Bench',
  category: 'absolute', sets: 1, reps: 5, defaultWeight: 0, note: '', isWave: true,
  waveConfig: { id: 'config', exerciseId: 'lift', baseMax: 100 }, warmups: [],
  weeks: [{ id: 'week', waveConfigId: 'config', weekIndex: 0, label: '5s' }],
  weekSets: { week: [{ id: 'set', waveWeekId: 'week', setIndex: 0, reps: 5, percentage: 0.5, isBackoff: false }] },
}
let root: Root
let container: HTMLDivElement
let props: ComponentProps<typeof WorkoutView>
const button = (text: string) => {
  const found = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)
  if (!found) throw new Error(`Missing button: ${text}`)
  return found
}
const render = async () => { await act(async () => root.render(h(WorkoutView, props))) }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  db.select.mockReset().mockImplementation(async (sql: string) => sql.includes('FROM workout_logs') ? [{ id: 'workout' }] : [])
  db.execute.mockReset().mockResolvedValue({ rowsAffected: 1 })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  props = {
    programId: 'program', blockNum: 1, currentWeek: 0, currentDay: 0, cycle: 0,
    days: [{ id: 'day', programId: 'program', dayIndex: 0, name: 'Day 1', subtitle: 'Upper', focus: 'Strength', exercises: [exercise] }],
    waveExercises: [exercise], getEffectiveMax: () => 200, maxesLoading: false, maxesError: null,
    onSelectDay: vi.fn(), onOpenSettings: vi.fn(), onWeekChange: vi.fn(), onReload: vi.fn(),
    onAdvanceWeek: vi.fn(), onAdvanceBlock: vi.fn(), onArchiveExercise: vi.fn(), onSetDefaultWeight: vi.fn().mockResolvedValue(undefined),
  }
})
afterEach(async () => {
  await act(async () => root.unmount())
  await resetWorkoutSessionCache()
  container.remove()
})

describe('workout display and progression in React', () => {
  it('hides defaults and blocks progression until parent maxima are ready, then updates from the parent', async () => {
    props.maxesLoading = true
    await render()
    expect(container.querySelector('input')).toBeNull()
    expect(button('Advance to Week 2 →').disabled).toBe(true)
    await act(async () => button('Advance to Week 2 →').click())
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
    props.maxesLoading = false
    await render()
    expect(container.querySelector('input')?.value).toBe('100')
    props.getEffectiveMax = () => 300
    await render()
    expect(container.querySelector('input')?.value).toBe('150')
    expect(db.select.mock.calls.some(([sql]) => sql.includes('FROM training_maxes'))).toBe(false)
  })

  it('displays maxima errors, blocks sets and progression, and awaits parent retry', async () => {
    const retry = deferred()
    props.maxesError = 'Training maxima unavailable'
    props.onReload = vi.fn(() => retry.promise)
    await render()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Training maxima unavailable')
    expect(container.querySelector('input')).toBeNull()
    expect(button('Advance to Week 2 →').disabled).toBe(true)
    await act(async () => button('Retry saving / loading').click())
    expect(props.onReload).toHaveBeenCalledOnce()
    expect(button('Retry saving / loading').disabled).toBe(true)
    await act(async () => retry.resolve())
  })

  it('waits for queued set writes and rejects rapid footer double clicks until progression resolves', async () => {
    const write = deferred()
    const progress = deferred()
    props.onAdvanceWeek = vi.fn(() => progress.promise)
    await render()
    db.execute.mockImplementation((sql: string) => sql.includes('INTO set_logs') ? write.promise : Promise.resolve({}))
    await act(async () => button('✓').click())
    await act(async () => {
      button('Advance to Week 2 →').click()
      button('Advance to Week 2 →').click()
    })
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
    await act(async () => write.resolve())
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    expect(button('Advance to Week 2 →').disabled).toBe(true)
    await act(async () => button('Advance to Week 2 →').click())
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    await act(async () => progress.resolve())
    expect(button('Advance to Week 2 →').disabled).toBe(false)
  })

  it('shares the action guard between real controls and footer', async () => {
    const progress = deferred()
    props.onAdvanceWeek = vi.fn(() => progress.promise)
    await render()
    await act(async () => button('Wk1 (5s) · Block 1').click())
    await act(async () => {
      button('Advance to Week 2 →').click()
      button('Advance to Week 2').click()
    })
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    expect(props.onWeekChange).not.toHaveBeenCalled()
    expect(button('Advance to Week 2').disabled).toBe(true)
    await act(async () => progress.resolve())
  })

  it('does not advance an unmounted workout after its pending save finishes', async () => {
    const write = deferred()
    await render()
    db.execute.mockImplementation((sql: string) => sql.includes('INTO set_logs') ? write.promise : Promise.resolve({}))
    await act(async () => button('✓').click())
    await act(async () => button('Advance to Week 2 →').click())
    await act(async () => root.render(null))
    await act(async () => write.resolve())
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
  })

  it('holds the navigation guard through async day selection and displays progression errors', async () => {
    const nextDay = deferred()
    props.days = [...props.days, { ...props.days[0], id: 'day-2', dayIndex: 1, name: 'Day 2' }]
    props.onSelectDay = vi.fn(() => nextDay.promise)
    await render()
    await act(async () => {
      button('Next Day →').click()
      button('Next Day →').click()
    })
    expect(props.onSelectDay).toHaveBeenCalledOnce()
    expect(button('Next Day →').disabled).toBe(true)
    await act(async () => nextDay.resolve())
    props.onSelectDay = vi.fn().mockRejectedValue(new Error('Progression failed'))
    await render()
    await act(async () => button('Next Day →').click())
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Progression failed')
    expect(button('Next Day →').disabled).toBe(false)
  })

  it('shows save errors, blocks progression, retries the write, then allows progression', async () => {
    await render()
    db.execute.mockRejectedValueOnce(new Error('Disk full'))
    await act(async () => button('✓').click())
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Disk full')
    expect(button('Advance to Week 2 →').disabled).toBe(true)
    await act(async () => button('Retry saving / loading').click())
    expect(container.querySelector('[role="alert"]')).toBeNull()
    await act(async () => button('Advance to Week 2 →').click())
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
  })

  it('can remove the last day and restore it without changing hook order', async () => {
    await render()
    const days = props.days
    props.days = []
    await render()
    expect(container.textContent).toContain('No workout days')
    props.days = days
    await render()
    expect(container.querySelector('input')?.value).toBe('100')
  })
})
