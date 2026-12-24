// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { SetRow } from './SetRow'
import type { SetLogState } from '../../hooks/useWorkoutLog'
import { storedWeight } from '../../lib/units'
import { useSettingsStore } from '../../store/settingsStore'

vi.mock('../../lib/haptics', () => ({ hapticLight: vi.fn() }))

const baseSet = { index: 0, label: 'S1', weight: 100, reps: 5, isWarmup: false as const, isBackoff: false as const }
let root: Root
let host: HTMLDivElement
let onRepsChange: Mock<(exerciseId: string, setIndex: number, value: string) => void>
let onWeightChange: Mock<(exerciseId: string, setIndex: number, value: string) => void>
let onToggleComplete: Mock<(exerciseId: string, setIndex: number, defaultWeight?: number, defaultReps?: number) => void>
let onClear: Mock<(exerciseId: string, setIndex: number) => void>

function log(overrides: Partial<SetLogState> = {}): SetLogState {
  return { id: 'log', exerciseId: 'exercise', setIndex: 0, weight: 100, reps: 5, isCompleted: false, ...overrides }
}

function render(props: Partial<Parameters<typeof SetRow>[0]> = {}) {
  act(() => root.render(h(SetRow, {
    set: baseSet,
    mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
    exerciseId: 'exercise',
    categoryBadge: '#fff',
    barWeight: 45,
    availablePlates: [45, 25, 10, 5, 2.5],
    onWeightChange,
    onRepsChange,
    onToggleComplete,
    onClear,
    ...props,
  })))
}

function input(label: string) {
  const element = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  if (!element) throw new Error(`Missing input: ${label}`)
  return element
}

function type(element: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  useSettingsStore.setState({ raw: { unit_system: 'lb' }, loaded: true })
  onRepsChange = vi.fn()
  onWeightChange = vi.fn()
  onToggleComplete = vi.fn()
  onClear = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('SetRow reps editing', () => {
  it('keeps an erased field empty while focused, then accepts a replacement integer', () => {
    render({ logState: log({ reps: null }) })
    const reps = input('Reps')
    act(() => reps.focus())
    type(reps, '')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '')
    expect(reps.value).toBe('')

    render({ logState: log({ reps: null }) })
    expect(input('Reps').value).toBe('')
    type(input('Reps'), '8')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '8')
    expect(input('Reps').value).toBe('8')
  })

  it('accepts the full integer range and rejects decimals and oversized digits', () => {
    render({ logState: log({ reps: 5 }) })
    const reps = input('Reps')
    expect(reps.inputMode).toBe('numeric')

    type(reps, '100')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '100')
    type(reps, '5.5')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '100')
    type(reps, '101')
    expect(reps.value).toBe('100')
    type(reps, '1000')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '100')
    type(reps, '-3')
    expect(onRepsChange).toHaveBeenLastCalledWith('exercise', 0, '100')
  })

  it.each([
    ['kg', 'kilograms', '908'],
    ['lb', 'pounds', '2500'],
  ])('rejects oversized %s loads before they can appear as saved', (unit, label, oversized) => {
    useSettingsStore.setState({ raw: { unit_system: unit }, loaded: true })
    render()
    const weight = input(`Weight in ${label}`)
    type(weight, '120')
    type(weight, oversized)
    expect(weight.value).toBe('120')
    expect(onWeightChange).toHaveBeenCalledOnce()
  })

  it('clears the local reps draft on blur', () => {
    render({ logState: log({ reps: 5 }) })
    const reps = input('Reps')
    act(() => reps.focus())
    type(reps, '')
    expect(reps.value).toBe('')
    act(() => reps.blur())
    expect(input('Reps').value).toBe('5')
  })

  it('clears the reps draft when toggled complete', () => {
    render({ logState: log({ reps: null }) })
    const reps = input('Reps')
    act(() => reps.focus())
    type(reps, '')
    expect(reps.value).toBe('')
    const complete = host.querySelector<HTMLButtonElement>('button[aria-label^="Mark"]')!
    act(() => complete.click())
    expect(onToggleComplete).toHaveBeenCalledWith('exercise', 0, 100, 5)
    expect(input('Reps').value).toBe('5')
  })

  it('exposes completion state and an accessible clear action', () => {
    render({ logState: log({ reps: 8 }) })
    const complete = host.querySelector<HTMLButtonElement>('button[aria-label^="Mark"]')!
    expect(complete.getAttribute('aria-pressed')).toBe('false')
    expect(complete.getAttribute('aria-label')).toContain('S1')

    const clear = host.querySelector<HTMLButtonElement>('button[aria-label^="Clear set"]')!
    expect(clear).toBeTruthy()
    act(() => clear.click())
    const yes = [...host.querySelectorAll('button')].find(button => button.textContent === 'Yes')!
    act(() => yes.click())
    expect(onClear).toHaveBeenCalledWith('exercise', 0)
  })

  it('gives weight and reps inputs a 44px touch target', () => {
    render()
    expect(input('Weight in pounds').className).toContain('min-h-[44px]')
    expect(input('Reps').className).toContain('min-h-[44px]')
  })
})

describe('SetRow plate display', () => {
  it('loads 100 kg with a 20 kg bar using 20 kg plates per side', () => {
    useSettingsStore.setState({ raw: { unit_system: 'kg' }, loaded: true })
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
      logState: log({ weight: storedWeight(100, 'kg') }),
      barWeight: 20,
      availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
    })
    expect(host.textContent).not.toContain('No exact plate combination')
    expect(host.textContent).toContain('20')
    expect(host.textContent).toContain('kg per side')
  })

  it('loads 22.5 kg with a 20 kg bar using a 1.25 kg plate per side', () => {
    useSettingsStore.setState({ raw: { unit_system: 'kg' }, loaded: true })
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
      logState: log({ weight: storedWeight(22.5, 'kg') }),
      barWeight: 20,
      availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
    })
    expect(host.textContent).toContain('1.25')
    expect(host.textContent).not.toContain('No exact plate combination')
  })

  it('uses the displayed metric bar when calculating a legacy converted bar', () => {
    useSettingsStore.setState({ raw: { unit_system: 'kg' }, loaded: true })
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
      logState: log({ weight: storedWeight(60, 'kg') }),
      barWeight: 22.5,
      availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
    })
    expect(host.textContent).not.toContain('No exact plate combination')
    expect(host.textContent).toContain('15')
    expect(host.textContent).toContain('2.5')
    expect(host.textContent).toContain('1.25')
  })

  it('shows the exact no-combination message when the load is impossible', () => {
    useSettingsStore.setState({ raw: { unit_system: 'kg' }, loaded: true })
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
      logState: log({ weight: storedWeight(21, 'kg') }),
      barWeight: 20,
      availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
    })
    expect(host.textContent).toContain('No exact plate combination')
  })

  it('retains a custom pound inventory', () => {
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: true },
      logState: log({ weight: 145 }),
      barWeight: 45,
      availablePlates: [45, 25],
    })
    expect(host.textContent).toContain('25')
    expect(host.textContent).not.toContain('No exact plate combination')
  })

  it('does not show barbell math for machines or dumbbells', () => {
    render({
      mode: { bodyweight: false, repsOnly: false, eachSide: false, barbell: false },
      logState: log({ weight: 270 }),
      barWeight: 45,
      availablePlates: [45, 25, 10, 5, 2.5],
    })
    expect(host.textContent).not.toContain('per side')
    expect(host.textContent).not.toContain('No exact plate combination')
  })
})