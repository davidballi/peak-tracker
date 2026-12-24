// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { NoteModal } from './NoteModal'

import type { NoteEntry } from '../../hooks/useNotes'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

let root: Root
let host: HTMLDivElement
let onSave: Mock<(note: string) => Promise<void>>
let onClose: Mock<() => void>
let loadPreviousNotes: Mock<() => Promise<NoteEntry[]>>

const button = (text: string) => {
  const found = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)
  if (!found) throw new Error(`Missing button: ${text}`)
  return found
}

function modal() {
  return h(NoteModal, {
    type: 'exercise',
    title: 'Exercise Notes',
    subtitle: 'Bench',
    currentNote: 'Original',
    onSave,
    onClose,
    loadPreviousNotes,
  })
}

async function render() {
  await act(async () => { root.render(modal()) })
}

async function changeNote(value: string) {
  const textarea = host.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(element: HTMLElement) {
  await act(async () => { element.click() })
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  onSave = vi.fn().mockResolvedValue(undefined)
  onClose = vi.fn()
  loadPreviousNotes = vi.fn().mockResolvedValue([])
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

describe('NoteModal async saving', () => {
  it('contains keyboard focus and returns it to the opener on dismissal', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    try {
      opener.focus()
      await render()
      const dialog = host.querySelector('dialog')!
      expect(dialog.open).toBe(true)
      expect(document.activeElement).toBe(host.querySelector('textarea'))
      const cancel = button('Cancel')
      await act(async () => {
        cancel.focus()
        cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
      })
      expect(document.activeElement).toBe(button('×'))
      await act(async () => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })) })
      expect(onClose).toHaveBeenCalledOnce()
      await act(async () => root.render(null))
      expect(document.activeElement).toBe(opener)
    } finally {
      opener.remove()
    }
  })

  it('awaits onSave before closing and prevents duplicate saves', async () => {
    const pending = deferred<void>()
    onSave.mockReturnValueOnce(pending.promise)
    await render()
    await changeNote('Updated note')

    const save = button('Save')
    await click(save)
    await click(save)

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith('Updated note')
    expect(onClose).not.toHaveBeenCalled()
    expect(button('Saving…').disabled).toBe(true)

    await act(async () => { pending.resolve() })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(button('Save').disabled).toBe(false)
  })

  it('preserves input and shows a save error without closing, then allows retry', async () => {
    onSave.mockRejectedValueOnce(new Error('Disk full')).mockResolvedValueOnce(undefined)
    await render()
    await changeNote('Keep this draft')

    await click(button('Save'))

    expect(onSave).toHaveBeenCalledWith('Keep this draft')
    expect(onClose).not.toHaveBeenCalled()
    expect(host.querySelector('textarea')!.value).toBe('Keep this draft')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Disk full')
    expect(button('Save').disabled).toBe(false)

    await click(button('Save'))
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('NoteModal previous notes', () => {
  it('handles load failures without blocking saving', async () => {
    loadPreviousNotes.mockRejectedValueOnce(new Error('History unavailable'))
    await render()

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('History unavailable')
    expect(host.textContent).not.toContain('PREVIOUS NOTES')

    await changeNote('New note')
    await click(button('Save'))
    expect(onSave).toHaveBeenCalledWith('New note')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ignores previous notes that resolve after a newer request', async () => {
    const old = deferred<NoteEntry[]>()
    loadPreviousNotes.mockReturnValueOnce(old.promise)
    await render()

    loadPreviousNotes = vi.fn().mockResolvedValue([{ id: 'new', note: 'Newest history', createdAt: '2026-01-02' }])
    await act(async () => { root.render(modal()) })
    expect(host.textContent).toContain('Newest history')

    old.resolve([{ id: 'old', note: 'Stale history', createdAt: '2026-01-01' }])
    await act(async () => { await old.promise })
    expect(host.textContent).toContain('Newest history')
    expect(host.textContent).not.toContain('Stale history')
  })
})