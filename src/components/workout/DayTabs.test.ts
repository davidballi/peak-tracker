// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DayTabs } from './DayTabs'
import type { DayWithExercises } from '../../types/program'

let root: Root
let host: HTMLDivElement
const onSelectDay = vi.fn()

function day(id: string, name: string, subtitle: string): DayWithExercises {
  return { id, programId: 'p', dayIndex: 0, name, subtitle, focus: '', exercises: [] }
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  onSelectDay.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function render(days: DayWithExercises[], currentDay = 0) {
  act(() => root.render(createElement(DayTabs, { days, currentDay, onSelectDay })))
}

describe('DayTabs', () => {
  it('scrolls horizontally with non-wrapping 44px labels', () => {
    render([
      day('a', 'Day 1', 'Lower Body Strength'),
      day('b', 'Day 2', 'Shoulders & Athletic'),
    ])
    const list = host.firstElementChild as HTMLElement
    expect(list.className).toContain('overflow-x-auto')
    const tabs = [...host.querySelectorAll('button')]
    expect(tabs[0].className).toContain('flex-shrink-0')
    expect(tabs[0].className).toContain('whitespace-nowrap')
    expect(tabs[0].className).toContain('min-h-[44px]')
    expect(tabs[0].className).toContain('min-w-[44px]')
  })

  it('renders the editable subtitle as the tab label, matching ProgramBuilder', () => {
    render([day('a', 'Day 1', 'Squat Day'), day('b', 'Day 2', 'Bench Day')])
    const tabs = [...host.querySelectorAll('button')]
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Squat Day', 'Bench Day'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs[1].getAttribute('aria-selected')).toBe('false')
  })

  it('falls back to the day name for legacy blank subtitles', () => {
    render([day('a', 'Lower Body Strength', '')])
    expect(host.querySelector('button')!.textContent).toBe('Lower Body Strength')
  })

  it('selects the tapped day', () => {
    render([day('a', 'Day 1', 'Squat Day'), day('b', 'Day 2', 'Bench Day')])
    act(() => [...host.querySelectorAll('button')][1].click())
    expect(onSelectDay).toHaveBeenCalledWith(1)
  })
})