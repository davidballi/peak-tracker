// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { AnimatePresence } from 'framer-motion'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmModal } from './ConfirmModal'

// jsdom has no top layer. Keep native API calls observable; focus containment
// and keyboard behavior are exercised against the component's real DOM.
let root: Root
let host: HTMLDivElement
let opener: HTMLButtonElement
const cancel = vi.fn()
const confirm = vi.fn()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
  host = document.createElement('div')
  opener = document.createElement('button')
  document.body.append(opener, host)
  opener.focus()
  root = createRoot(host)
  cancel.mockClear()
  confirm.mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  opener.remove()
})

function render(loading = false) {
  act(() => root.render(createElement(ConfirmModal, {
    title: 'Delete program?', message: 'Your program will be removed.', detail: 'Cannot undo.',
    onCancel: cancel, onConfirm: confirm, loading,
  })))
}

describe('ConfirmModal accessibility', () => {
  it('supports older iOS without native modal dialogs and restores background state', () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: undefined })
    host.setAttribute('aria-hidden', 'false')
    host.style.pointerEvents = 'auto'
    render()
    const dialog = document.querySelector('dialog')!
    expect(host.getAttribute('aria-hidden')).toBe('true')
    expect(host.hasAttribute('inert')).toBe(true)
    expect(host.style.pointerEvents).toBe('none')
    expect(document.body.style.overflow).toBe('hidden')
    act(() => opener.focus())
    expect(document.activeElement).toBe(dialog)
    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(cancel).toHaveBeenCalledOnce()
    act(() => root.render(null))
    expect(host.getAttribute('aria-hidden')).toBe('false')
    expect(host.hasAttribute('inert')).toBe(false)
    expect(host.style.pointerEvents).toBe('auto')
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(opener)
  })

  it('keeps one focus trap when an editor exits beneath another fallback dialog', () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: undefined })
    const modal = (title: string) => createElement(ConfirmModal, {
      key: title, title, message: 'Ready?', onCancel: cancel, onConfirm: confirm,
    })
    act(() => root.render([modal('First')]))
    act(() => root.render([modal('First'), modal('Second')]))
    const top = document.querySelectorAll('dialog')[1]
    expect(top.contains(document.activeElement)).toBe(true)
    act(() => root.render([modal('Second')]))
    expect(top.contains(document.activeElement)).toBe(true)
    expect(document.body.style.overflow).toBe('hidden')
    act(() => opener.focus())
    expect(document.activeElement).toBe(top)
    act(() => root.render(null))
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(opener)
  })

  it('focuses the dialog when mounted already loading', () => {
    render(true)
    expect(document.activeElement).toBe(document.querySelector('dialog'))
  })

  it('remains modal throughout AnimatePresence exit and restores focus only after removal', async () => {
    const modal = createElement(ConfirmModal, {
      key: 'confirm', title: 'Delete?', message: 'Delete this item?', onCancel: cancel, onConfirm: confirm,
    })
    act(() => root.render(createElement(AnimatePresence, null, modal)))
    const dialog = document.querySelector('dialog')!
    act(() => root.render(createElement(AnimatePresence)))
    expect(dialog.isConnected).toBe(true)
    expect(dialog.open).toBe(true)
    expect(document.activeElement).not.toBe(opener)
    act(() => dialog.dispatchEvent(new Event('cancel', { cancelable: true })))
    expect(cancel).not.toHaveBeenCalled()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)) })
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('survives StrictMode effect replay and does not describe a missing detail', () => {
    act(() => root.render(createElement(StrictMode, null, createElement(ConfirmModal, {
      title: 'Continue?', message: 'Ready?', onCancel: cancel, onConfirm: confirm,
    }))))
    const dialog = document.querySelector('dialog')!
    expect(dialog.open).toBe(true)
    expect(dialog.getAttribute('aria-describedby')!.split(' ')).toHaveLength(1)
    expect(dialog.contains(document.activeElement)).toBe(true)
    act(() => root.render(null))
    expect(document.activeElement).toBe(opener)
  })

  it('confirms or cancels explicitly and dismisses only direct backdrop clicks', () => {
    render()
    const dialog = document.querySelector('dialog')!
    const [yes, no] = [...dialog.querySelectorAll('button')]
    act(() => document.getElementById(dialog.getAttribute('aria-labelledby')!)!.click())
    expect(cancel).not.toHaveBeenCalled()
    act(() => yes.click())
    expect(confirm).toHaveBeenCalledOnce()
    act(() => no.click())
    expect(cancel).toHaveBeenCalledOnce()
    act(() => dialog.click())
    expect(cancel).toHaveBeenCalledTimes(2)
  })

  it('opens a named native modal with its message and detail as description', () => {
    render()
    const dialog = document.querySelector('dialog')!
    expect(dialog).not.toBeNull()
    expect(dialog.open).toBe(true)
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Delete program?')
    const description = dialog.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
    expect(description).toContain('Your program will be removed.')
    expect(description).toContain('Cannot undo.')
  })

  it('moves focus to Cancel, wraps Tab in both directions, and restores the opener', () => {
    render()
    const buttons = [...document.querySelectorAll('dialog button')]
    const [yes, no] = buttons as HTMLButtonElement[]
    expect(document.activeElement).toBe(no)
    act(() => no.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })))
    expect(document.activeElement).toBe(yes)
    act(() => yes.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })))
    expect(document.activeElement).toBe(no)
    act(() => root.render(null))
    expect(document.activeElement).toBe(opener)
  })

  it('handles Escape on a focused button even if the WebView never sends cancel', () => {
    render()
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => document.activeElement!.dispatchEvent(escape))
    expect(cancel).toHaveBeenCalledOnce()
    expect(escape.defaultPrevented).toBe(true)
  })

  it('cancels native Escape without letting the browser bypass exit animations', () => {
    render()
    const event = new Event('cancel', { cancelable: true })
    act(() => document.querySelector('dialog')!.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(cancel).toHaveBeenCalledOnce()
    expect(document.querySelector('dialog')!.open).toBe(true)
  })

  it('blocks repeat confirmation and dismissal while loading, without losing focus', () => {
    render()
    render(true)
    const dialog = document.querySelector('dialog')!
    expect(dialog.getAttribute('aria-busy')).toBe('true')
    const buttons = [...dialog.querySelectorAll('button')]
    expect(buttons.every((button) => button.disabled)).toBe(true)
    act(() => {
      buttons.forEach((button) => button.click())
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      dialog.click()
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(cancel).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dialog)
    render(false)
    expect(document.activeElement).toBe(buttons[1])
    expect(buttons.every((button) => !button.disabled)).toBe(true)
  })
})
