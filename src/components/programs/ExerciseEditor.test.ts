// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExerciseEditor, type ExerciseFormData } from './ExerciseEditor'
import { useSettingsStore } from '../../store/settingsStore'

let root: Root
let host: HTMLDivElement
const onSave = vi.fn()
const onClose = vi.fn()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  onSave.mockReset()
  onClose.mockReset()
  useSettingsStore.setState(useSettingsStore.getInitialState())
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useSettingsStore.setState(useSettingsStore.getInitialState())
})

function input(id: string) {
  const field = host.querySelector<HTMLInputElement>(`#${id}`)
  if (!field) throw new Error(`Missing input ${id}`)
  return field
}

function enter(id: string, text: string) {
  act(() => {
    const field = input(id)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
  if (!button) throw new Error(`Missing button ${label}`)
  await act(async () => button.click())
}

async function render(initial?: ExerciseFormData) {
  await act(async () => root.render(createElement(ExerciseEditor, { initial, onSave, onClose })))
}

const standard: ExerciseFormData = {
  name: 'Row', category: 'acc', sets: 3, reps: 10, defaultWeight: 65, note: '', isWave: false, baseMax: 0,
}

describe('ExerciseEditor bounded inputs', () => {
  it('rejects persisted-typo set counts before saving', async () => {
    await render(standard)
    enter('exercise-sets', '30000')
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/50/)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('accepts a set count at the cap', async () => {
    onSave.mockResolvedValue(undefined)
    await render(standard)
    enter('exercise-sets', '50')
    await click('Save Changes')
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ sets: 50 }))
  })

  it('rejects reps beyond the supported maximum', async () => {
    await render(standard)
    enter('exercise-reps', '101')
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/100/)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('rejects oversized and negative weights', async () => {
    await render(standard)
    enter('exercise-weight', '2001')
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/2000/)
    enter('exercise-weight', '-1')
    await click('Save Changes')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('rejects an oversized training max for wave lifts', async () => {
    await render({ ...standard, isWave: true, baseMax: 225 })
    enter('training-max', '2001')
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/2000/)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('does not convert a typed 0 back to the previous count on change', async () => {
    onSave.mockResolvedValue(undefined)
    await render(standard)
    enter('exercise-sets', '0')
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/1 and 50/)
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('ExerciseEditor sheet accessibility', () => {
  it('renders a named modal dialog with keyboard-safe scrolling and 44px controls', async () => {
    await render(standard)
    const dialog = host.querySelector('dialog')
    expect(dialog).not.toBeNull()
    expect(dialog!.getAttribute('aria-label')).toBe('Edit Exercise')
    expect(dialog!.getAttribute('aria-modal')).toBe('true')
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    const panel = dialog!.firstElementChild as HTMLElement
    expect(panel.className).toContain('overflow-y-auto')
    expect(panel.className).toContain('env(safe-area-inset-bottom)')
    const close = [...host.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === 'Close')!
    expect(close.className).toContain('min-w-[44px]')
    expect(close.className).toContain('min-h-[44px]')
  })
})