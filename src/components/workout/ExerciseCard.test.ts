// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ExerciseWithWave } from '../../types/program'
import { storedWeight } from '../../lib/units'
import { useSettingsStore } from '../../store/settingsStore'

const movement = vi.hoisted(() => vi.fn())
vi.mock('../../lib/athletic', () => ({
  movement: (key: string) => movement(key),
}))

import { ExerciseCard } from './ExerciseCard'

let root: Root
let host: HTMLDivElement
const onDelete = vi.fn()
const noop = vi.fn()

function exercise(overrides: Partial<ExerciseWithWave> = {}): ExerciseWithWave {
  return {
    id: 'exercise',
    dayId: 'day',
    exerciseIndex: 0,
    exerciseKey: 'leg_press',
    name: 'Leg Press',
    category: 'acc',
    sets: 1,
    reps: 10,
    defaultWeight: 270,
    note: '',
    isWave: false,
    ...overrides,
  }
}

function render(item: ExerciseWithWave) {
  act(() => root.render(h(ExerciseCard, {
    useAthleticWarmups: false,
    notesDisabled: false,
    exercise: item,
    weekIndex: 0,
    currentMax: 0,
    getSetLog: () => undefined,
    barWeight: 45,
    availablePlates: [45, 25, 10, 5, 2.5],
    onWeightChange: noop,
    onRepsChange: noop,
    onToggleComplete: noop,
    onClearSet: noop,
    onDelete,
    onNoteClick: noop,
  })))
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  useSettingsStore.setState({ raw: { unit_system: 'lb' }, loaded: true })
  movement.mockImplementation((key: string) => ({
    bodyweight: ['dips', 'chin_up', 'pull_up', 'push_up'].includes(key),
    repsOnly: false,
    eachSide: false,
    barbell: ['bench', 'squat', 'deadlift', 'ohp', 'rdl'].includes(key),
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('does not show barbell plate math for machine or dumbbell exercises in non-Athletic programs', () => {
  render(exercise({ exerciseKey: 'leg_press', name: 'Leg Press', defaultWeight: 270 }))
  expect(movement).toHaveBeenCalledWith('leg_press')
  expect(host.textContent).not.toContain('per side')
  expect(host.textContent).not.toContain('No exact plate combination')
})

it('does not show barbell plate math for weighted bodyweight exercises', () => {
  render(exercise({
    exerciseKey: 'dips',
    name: 'Dips',
    defaultWeight: storedWeight(50, 'lb'),
  }))
  expect(host.textContent).not.toContain('per side')
  expect(host.textContent).not.toContain('No exact plate combination')
})

it('shows plate math for a plausible barbell exercise regardless of source program', () => {
  render(exercise({ exerciseKey: 'bench', name: 'Bench Press', defaultWeight: 135 }))
  expect(movement).toHaveBeenCalledWith('bench')
  expect(host.textContent).toContain('45')
  expect(host.textContent).toContain('per side')
})

it('labels the delete action with the exercise name', () => {
  render(exercise({ name: 'Leg Press' }))
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Delete Leg Press"]')
  expect(button).toBeTruthy()
  act(() => button!.click())
  expect(onDelete).toHaveBeenCalled()
})

it('uses bodyweight modality for non-Athletic bodyweight exercises', () => {
  render(exercise({ exerciseKey: 'chin_up', name: 'Chin-Up', defaultWeight: 0 }))
  expect(host.textContent).toContain('BW = 0')
  expect(host.querySelector('input[aria-label="Added pounds"]')).toBeTruthy()
})