// @vitest-environment jsdom
import { act, createElement as h, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkoutView } from './WorkoutView'
import { useSettingsStore } from '../../store/settingsStore'
import { resetWorkoutSessionCache } from '../../hooks/useWorkoutLog'
import type { ExerciseWithWave } from '../../types/program'

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock('../../lib/db', () => ({
  getDb: async () => db,
  withTransaction: (fn: (connection: typeof db) => Promise<unknown>) => fn(db),
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
}))
const preferences = vi.hoisted(() => ({ autoAdvanceWeek: false, barWeight: 45, availablePlates: [45, 25, 10, 5, 2.5], restTimerSeconds: 90 }))
vi.mock('../../hooks/useSettings', () => ({ useSettings: () => ({ settings: preferences }) }))
vi.mock('../../hooks/useNotes', () => ({ useNotes: () => ({ exerciseNotes: {}, workoutNote: '' }) }))

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((yes) => { resolve = yes })
  return { promise, resolve }
}
const exercise: ExerciseWithWave = {
  id: 'lift', dayId: 'day', exerciseIndex: 0, exerciseKey: 'bench', name: 'Bench',
  category: 'absolute', sets: 1, reps: 5, defaultWeight: 0, note: '', isWave: true,
  waveConfig: { id: 'config', exerciseId: 'lift', baseMax: 100 }, warmups: [],
  weeks: [{ id: 'week', waveConfigId: 'config', weekIndex: 0, label: 'Wk1 (5s)' }],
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
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) })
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
  vi.unstubAllGlobals()
  await act(async () => root.unmount())
  useSettingsStore.getState().setRaw({})
  preferences.autoAdvanceWeek = false
  preferences.barWeight = 45
  preferences.availablePlates = [45, 25, 10, 5, 2.5]
  await resetWorkoutSessionCache()
  container.remove()
})

describe('workout display and progression in React', () => {
  it('keeps the saved third warmup and edits the original work row on older Athletic workouts', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = [{
      ...exercise,
      warmups: [0.4, 0.5, 0.6].map((percentage, setIndex) => ({
        id: String(setIndex), waveConfigId: 'config', setIndex, reps: setIndex === 2 ? 3 : 5, percentage,
      })),
    }]
    db.select.mockImplementation(async (sql: string) => sql.includes('FROM workout_logs')
      ? [{ id: 'workout', athletic_warmups: 3 }]
      : [{ id: 'top', exercise_id: 'lift', set_index: 3, reps: 5, weight: 123, is_completed: 1 }])
    await render()
    expect(container.textContent).toContain('25% complete')
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('[aria-label="Weight in pounds"]'), el => el.value))
      .toEqual(['80', '100', '120', '123'])
    const checks = Array.from(container.querySelectorAll('button')).filter(btn => btn.textContent === '✓')
    await act(async () => checks[3].click())
    expect(db.execute.mock.calls.at(-1)?.[1]).toEqual(['top', 'workout', 'lift', 3, 123, 5, 0, expect.any(Number)])
  })

  it('requires a layout decision on partial sessions without moving the saved set', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = [{
      ...exercise,
      warmups: [0.4, 0.5, 0.6].map((percentage, setIndex) => ({
        id: String(setIndex), waveConfigId: 'config', setIndex, reps: 5, percentage,
      })),
    }]
    let layout: number | null = null
    db.select.mockImplementation(async (sql: string) => sql.includes('FROM workout_logs')
      ? [{ id: 'workout', athletic_warmups: layout }]
      : [{ id: 'partial', exercise_id: 'lift', set_index: 2, reps: 5, weight: 123, is_completed: 1 }])
    db.execute.mockImplementation(async (sql: string, values: number[]) => {
      if (sql.includes('UPDATE workout_logs')) layout = values[0]
    })
    await render()
    expect(container.querySelector('fieldset')?.disabled).toBe(true)
    await act(async () => button('2 warmups').click())
    expect(container.querySelector('fieldset')?.disabled).toBe(false)
    expect(container.textContent).toContain('33% complete')
    const checks = Array.from(container.querySelectorAll('button')).filter(btn => btn.textContent === '✓')
    await act(async () => checks[2].click())
    expect(db.execute.mock.calls.at(-1)?.[1]).toEqual(['partial', 'workout', 'lift', 2, 123, 5, 0, expect.any(Number)])
  })

  it('keeps decimal input and saves canonical pounds without converting prefills twice', async () => {
    useSettingsStore.getState().setRaw({ unit_system: 'kg' })
    preferences.barWeight = 20
    preferences.availablePlates = [25, 20, 15, 10, 5, 2.5, 1.25]
    await render()
    expect(container.textContent).toContain('TM: 90.72 kg')
    const input = container.querySelector<HTMLInputElement>('[aria-label="Weight in kilograms"]')!
    expect(input.value).toBe('45.36')
    for (const text of ['22', '22.', '22.5']) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(input.value).toBe(text)
    }
    await act(async () => button('✓').click())
    expect(db.execute.mock.calls.at(-1)?.[1][4]).toBeCloseTo(49.604, 2)
    expect(container.textContent).toContain('1.25')
    expect(container.textContent).not.toContain('No exact plate combination')
  })

  it('preserves the exact load if the displayed kg value is retyped', async () => {
    useSettingsStore.getState().setRaw({ unit_system: 'kg' })
    await render()
    const input = container.querySelector<HTMLInputElement>('[aria-label="Weight in kilograms"]')!
    input.focus()
    for (const text of ['45', '45.36']) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await act(async () => button('✓').click())
    expect(db.execute.mock.calls.at(-1)?.[1][4]).toBe(100)
  })

  it('advances once when two final checks arrive in one render', async () => {
    preferences.autoAdvanceWeek = true
    props.days[0].exercises = [{ ...exercise, isWave: false, sets: 2 }]
    await render()
    const checks = Array.from(container.querySelectorAll('button')).filter(btn => btn.textContent === '✓')
    await act(async () => { checks[0].click(); checks[1].click(); checks[1].click() })
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    expect(db.execute.mock.calls.at(-1)?.[1][6]).toBe(1)
  })

  it('auto-advances only on the last completed set after it is persisted', async () => {
    preferences.autoAdvanceWeek = true
    props.days[0].exercises = [{ ...exercise, isWave: false, sets: 2 }]
    await render()
    const checks = Array.from(container.querySelectorAll('button')).filter(btn => btn.textContent === '✓')
    await act(async () => checks[0].click())
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
    const write = deferred()
    db.execute.mockImplementationOnce(() => write.promise)
    await act(async () => checks[1].click())
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
    await act(async () => write.resolve())
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    await render()
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
  })

  it('never auto-advances a block or skips a remaining day', async () => {
    preferences.autoAdvanceWeek = true
    props.days.push({ ...props.days[0], id: 'day-2', dayIndex: 1 })
    await render()
    await act(async () => button('✓').click())
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
    props.currentDay = 1
    props.currentWeek = 3
    props.days[1].exercises = [{ ...exercise, isWave: false }]
    await render()
    await act(async () => button('✓').click())
    expect(props.onAdvanceBlock).not.toHaveBeenCalled()
    expect(props.onAdvanceWeek).not.toHaveBeenCalled()
  })

  it('shows the selected alternative only and reopens the logged variant after remount', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = ['leg_curl', 'rdl'].map((key, i) => ({
      ...exercise, id: key, exerciseKey: key, isWave: false, name: i ? 'RDL' : 'Leg Curl',
    }))
    await render()
    expect(container.querySelectorAll('input')).toHaveLength(2)
    await act(async () => button('RDL').click())
    await act(async () => button('✓').click())
    expect(db.execute.mock.calls.find(([sql]) => sql.includes('INTO set_logs'))?.[1][2]).toBe('rdl')
    expect(container.textContent).toContain('100% complete')
    await act(async () => root.render(null))
    await resetWorkoutSessionCache()
    db.select.mockImplementation(async (sql: string) => sql.includes('FROM workout_logs')
      ? [{ id: 'workout' }]
      : [{ id: 'saved', exercise_id: 'rdl', set_index: 0, reps: 5, weight: 0, is_completed: 1 }])
    await render()
    expect(button('RDL').getAttribute('aria-pressed')).toBe('true')
    expect(button('Leg Curl').disabled).toBe(true)
  })

  it('counts only active movements and pairs the first two rounds before the extra raise', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = ['lateral_raise', 'db_curl', 'box_jump'].map((key, i) => ({
      ...exercise, id: key, exerciseKey: key, isWave: false, name: key,
      category: i === 2 ? 'tech' : 'ss', sets: i === 1 ? 2 : 3,
    }))
    await render()
    expect(container.textContent).toContain('Finish · Round 3/3')
    expect(container.querySelectorAll('input')).toHaveLength(12)
    await act(async () => button('Skip').click())
    await act(async () => root.render(null))
    await render()
    expect(container.querySelectorAll('input')).toHaveLength(10)
    await act(async () => button('✓').click())
    expect(container.textContent).toContain('20% complete')
  })

  it('keeps elapsed workout time across navigation and pauses per workout', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    const now = vi.spyOn(Date, 'now').mockReturnValue(100000)
    try {
      await render()
      await act(async () => button('Start timer').click())
      await act(async () => root.render(null))
      now.mockReturnValue(190000)
      await render()
      await act(async () => button('Pause').click())
      expect(container.textContent).toContain('01:30')
    } finally {
      now.mockRestore()
    }
  })

  it('shows a minimum only after the rebuild and never on deload', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    await render()
    expect(container.textContent).not.toContain('5+')
    props.blockNum = 2
    await render()
    expect(container.textContent).toContain('5+')
    props.currentWeek = 3
    props.days[0].exercises = [{ ...exercise, weeks: [{ ...exercise.weeks![0], weekIndex: 3 }] }]
    await render()
    expect(container.textContent).not.toContain('5+')
  })

  it('logs unweighted dips as zero added load and jumps as reps only', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = ['dips', 'box_jump'].map(key => ({
      ...exercise, id: key, exerciseKey: key, isWave: false, name: key,
    }))
    await render()
    expect(container.querySelectorAll('input')).toHaveLength(3)
    expect(container.textContent).toContain('BW')
    await act(async () => button('✓').click())
    expect(db.execute.mock.calls.find(([sql]) => sql.includes('INTO set_logs'))?.[1].slice(2, 6))
      .toEqual(['dips', 0, 0, 5])
  })

  it('lets the lifter erase a prior load and log BW instead', async () => {
    props.sourceTemplateId = '531-athletic-v1'
    props.days[0].exercises = [{ ...exercise, isWave: false, exerciseKey: 'dips', defaultWeight: 25 }]
    await render()
    const input = container.querySelector<HTMLInputElement>('[aria-label="Added pounds"]')!
    expect(input.value).toBe('25')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('')
    await act(async () => button('✓').click())
    expect(db.execute.mock.calls.at(-1)?.[1].slice(4)).toEqual([0, 5, 1, expect.any(Number)])
  })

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

  it.each([[1, 'Wk2 (3s)'], [2, 'Wk3 (1s)']] as const)('uses the configured Classic week label at index %i', async (weekIndex, label) => {
    props.sourceTemplateId = '531-classic-v1'
    props.currentWeek = weekIndex
    props.waveExercises = [{ ...exercise, weeks: [{ id: 'week', waveConfigId: 'config', weekIndex, label }] }]
    props.days[0].exercises = props.waveExercises
    await render()
    await act(async () => button(`${label} · Block 1`).click())
    expect(button(`Advance to Week ${weekIndex + 2}`).disabled).toBe(false)
  })

  it('advances from the panel via the same day-reset path as the footer, not manual week selection', async () => {
    props.days.push({ ...props.days[0], id: 'day-2', dayIndex: 1, name: 'Day 2' })
    props.currentDay = 1
    await render()
    await act(async () => button('Wk1 (5s) · Block 1').click())
    await act(async () => button('Advance to Week 2').click())
    expect(props.onAdvanceWeek).toHaveBeenCalledOnce()
    expect(props.onWeekChange).not.toHaveBeenCalled()
    await act(async () => button('W3').click())
    expect(props.onWeekChange).toHaveBeenCalledWith(2)
  })

  it.each(['footer', 'panel'])('requires confirmation for the %s before starting a block', async (entry) => {
    props.currentWeek = 3
    await render()
    if (entry === 'panel') await act(async () => button('Wk4 (deload) · Block 1').click())
    const open = () => act(async () => button('Start New Block →').click())
    await open()
    expect(props.onAdvanceBlock).not.toHaveBeenCalled()
    const modalButton = (label: string) => [...document.querySelectorAll('dialog button')]
      .find(item => item.textContent === label) as HTMLButtonElement
    await act(async () => modalButton('Cancel').click())
    expect(props.onAdvanceBlock).not.toHaveBeenCalled()
    await open()
    await act(async () => modalButton('Start New Block').click())
    expect(props.onAdvanceBlock).toHaveBeenCalledOnce()
  })

  it('keeps Settings reachable during loading and failed saves', async () => {
    props.maxesLoading = true
    await render()
    const settings = () => container.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!
    await act(async () => settings().click())
    props.maxesLoading = false
    await render()
    db.execute.mockRejectedValueOnce(new Error('Disk full'))
    await act(async () => button('✓').click())
    await act(async () => settings().click())
    expect(props.onOpenSettings).toHaveBeenCalledTimes(2)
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
