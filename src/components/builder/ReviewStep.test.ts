// @vitest-environment jsdom
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ReviewStep } from './ReviewStep'
import type { GeneratedProgram } from '../../lib/program-generator'

it('deletes a nonfinal duplicate without crashing or remounting surviving cards', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const exercise = { name: 'Row', key: 'row', category: 'acc' as const, sets: 3, reps: 10, defaultWeight: 0, note: '', isWave: false, baseMax: 0 }
  function Harness() {
    const [program, setProgram] = useState({
      days: [{ name: 'Day', subtitle: 'Day 1', focus: '', exercises: [{ ...exercise }, { ...exercise }, { ...exercise, name: 'Curl', key: 'curl' }] }],
    } as GeneratedProgram)
    return createElement(ReviewStep, { program, onUpdate: setProgram, onConfirm: vi.fn() })
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    act(() => root.render(createElement(Harness)))
    const original = [...host.querySelectorAll('li')]
    act(() => original[0].querySelector('button')!.click())
    act(() => original[0].querySelector('button')!.click())
    const remaining = [...host.querySelectorAll('li')]
    expect(remaining).toHaveLength(2)
    expect(remaining[0]).toBe(original[1])
    expect(remaining[1]).toBe(original[2])
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})


it('does not enable whole-card dragging and exposes a 44px drag handle', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const exercise = { name: 'Row', key: 'row', category: 'acc' as const, sets: 3, reps: 10, defaultWeight: 0, note: '', isWave: false, baseMax: 0 }
  const program = { days: [{ name: 'Lower Body', subtitle: '', focus: '', exercises: [exercise] }] } as GeneratedProgram
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    act(() => root.render(createElement(ReviewStep, { program, onUpdate: () => {}, onConfirm: () => {} })))
    const card = host.querySelector('li')!
    expect(card.style.touchAction).not.toBe('none')
    expect(card.getAttribute('data-drag-handle')).toBeNull()
    const handle = card.querySelector<HTMLElement>('[data-drag-handle]')!
    expect(handle).not.toBeNull()
    expect(handle.getAttribute('role')).toBe('button')
    expect(handle.className).toContain('min-w-[44px]')
    expect(handle.className).toContain('min-h-[44px]')
    // Legacy empty subtitle falls back to the day name, never a blank tab.
    expect(host.textContent).toContain('Lower Body')
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})

it('requires both a day name and tab label before saving day edits', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const exercise = { name: 'Row', key: 'row', category: 'acc' as const, sets: 3, reps: 10, defaultWeight: 0, note: '', isWave: false, baseMax: 0 }
  const onUpdate = vi.fn()
  const program = { days: [{ name: 'Day 1', subtitle: 'Squat Day', focus: '', exercises: [exercise] }] } as GeneratedProgram
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const type = (field: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  try {
    act(() => root.render(createElement(ReviewStep, { program, onUpdate, onConfirm: () => {} })))
    const title = [...host.querySelectorAll('div')].find((item) =>
      item.classList.contains('cursor-pointer') && item.querySelector('.text-bright')?.textContent === 'Squat Day')!
    act(() => title.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    const fields = [...host.querySelectorAll<HTMLInputElement>('input')]
    const save = [...host.querySelectorAll('button')].find((item) => item.textContent === 'Save')!
    act(() => type(fields[1], ''))
    act(() => save.click())
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/tab label/i)
    expect(onUpdate).not.toHaveBeenCalled()
    act(() => type(fields[0], ''))
    act(() => save.click())
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/day name/i)
    expect(onUpdate).not.toHaveBeenCalled()
    act(() => type(fields[0], 'Day 1'))
    act(() => type(fields[1], 'Squat Day'))
    act(() => save.click())
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
      days: [expect.objectContaining({ name: 'Day 1', subtitle: 'Squat Day' })],
    }))
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})
