import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { motion, useIsPresent } from 'framer-motion'

interface ModalSheetProps {
  title: string
  labelledBy?: string
  describedBy?: string
  busy?: boolean
  centered?: boolean
  onClose: () => void
  children: ReactNode
}

const controls = ':is(button, input, textarea, select, a[href]):not(:disabled):not([type="hidden"]):not([tabindex="-1"])'

// iOS 14–15.3 has no native modal top layer. Hide siblings at every
// level so an editor can remain in its own component subtree.
function isolate(dialog: HTMLDialogElement) {
  const restore: Array<() => void> = []
  for (let node: HTMLElement = dialog; node !== document.body && node.parentElement; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || !(sibling instanceof HTMLElement)) continue
      const inert = sibling.hasAttribute('inert')
      const hidden = sibling.getAttribute('aria-hidden')
      const pointerEvents = sibling.style.pointerEvents
      sibling.setAttribute('inert', '')
      sibling.setAttribute('aria-hidden', 'true')
      sibling.style.pointerEvents = 'none'
      restore.push(() => {
        if (!inert) sibling.removeAttribute('inert')
        if (hidden === null) sibling.removeAttribute('aria-hidden')
        else sibling.setAttribute('aria-hidden', hidden)
        sibling.style.pointerEvents = pointerEvents
      })
    }
  }
  const overflow = document.body.style.overflow
  const containFocus = (event: FocusEvent) => {
    if (!dialog.contains(event.target as Node)) dialog.focus()
  }
  dialog.setAttribute('open', '')
  document.body.style.overflow = 'hidden'
  document.addEventListener('focusin', containFocus)
  return () => {
    dialog.removeAttribute('open')
    document.removeEventListener('focusin', containFocus)
    document.body.style.overflow = overflow
    restore.forEach(undo => undo())
  }
}

// An exiting sheet can stay mounted behind a new confirmation. Only the
// newest fallback dialog may trap focus or own background isolation.
const layers: Array<{ dialog: HTMLDialogElement; opener: Element | null }> = []
let release: (() => void) | undefined

function showFallback(dialog: HTMLDialogElement, opener: Element | null) {
  release?.()
  const layer = { dialog, opener }
  layers.push(layer)
  release = isolate(dialog)
  return () => {
    const index = layers.indexOf(layer)
    const above = layers[index + 1]
    layers.splice(index, 1)
    if (above) {
      if (dialog.contains(above.opener)) above.opener = layer.opener
      return
    }
    release?.()
    const previous = layers[layers.length - 1]
    release = previous && isolate(previous.dialog)
    if (layer.opener instanceof HTMLElement && layer.opener.isConnected) layer.opener.focus()
    else previous?.dialog.focus()
  }
}

export function ModalSheet({ title, labelledBy, describedBy, busy = false, centered, onClose, children }: ModalSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef(document.activeElement)
  const present = useIsPresent()
  const blocked = busy || !present

  useLayoutEffect(() => {
    const dialog = ref.current!
    const restore = typeof dialog.showModal === 'function' ? undefined : showFallback(dialog, opener.current)
    if (!restore) dialog.showModal()
    // WKWebView keeps the layout viewport tall when the keyboard opens.
    const viewport = window.visualViewport
    const resize = () => {
      if (!viewport) return
      dialog.style.height = `${viewport.height}px`
      dialog.style.top = `${viewport.offsetTop}px`
    }
    resize()
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      viewport?.removeEventListener('scroll', resize)
      if (restore) restore()
      else {
        dialog.close()
        if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus()
      }
    }
  }, [])

  useLayoutEffect(() => {
    const dialog = ref.current!
    if (blocked) dialog.focus()
    else (dialog.querySelector<HTMLElement>('[data-initial-focus]:enabled') ??
      dialog.querySelector<HTMLElement>('input:enabled, textarea:enabled') ?? dialog.querySelector<HTMLElement>(controls) ?? dialog).focus()
  }, [blocked])

  return (
    <motion.dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={labelledBy ? undefined : title}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-busy={busy}
      tabIndex={-1}
      className={`fixed inset-0 m-0 p-0 pt-[env(safe-area-inset-top)] w-full h-full max-w-none max-h-none border-none bg-black/70 text-text backdrop:bg-transparent flex justify-center ${centered ? 'z-[300] items-center' : 'z-[200] items-end'}`}
      onCancel={event => { event.preventDefault(); if (!blocked) onClose() }}
      onClick={event => { if (!blocked && event.target === event.currentTarget) onClose() }}
      onKeyDown={event => {
        const dialog = event.currentTarget
        if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          if (!blocked) onClose()
        }
        if (event.key !== 'Tab') return
        const items = dialog.querySelectorAll<HTMLElement>(controls)
        const first = items[0]
        const last = items[items.length - 1]
        if (blocked || !first) {
          event.preventDefault()
          dialog.focus()
        } else if (document.activeElement === dialog || document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault()
          const next = event.shiftKey ? last : first
          next.focus()
        }
      }}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
    >
      {children}
    </motion.dialog>
  )
}
