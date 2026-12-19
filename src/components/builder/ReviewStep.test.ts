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
