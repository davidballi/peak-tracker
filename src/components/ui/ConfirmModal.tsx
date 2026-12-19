import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, useIsPresent } from 'framer-motion'

interface ConfirmModalProps {
  title: string
  message: string
  detail?: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
  danger?: boolean
  loading?: boolean
}

export function ConfirmModal({
  title,
  message,
  detail,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  danger = false,
  loading = false,
}: ConfirmModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const messageId = useId()
  const detailId = useId()
  const isPresent = useIsPresent()
  const blocked = loading || !isPresent

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Native modal dialogs enter the top layer and make the rest of the page
    // inert, including when rendered inside transformed/animated ancestors.
    const nativeModal = typeof dialog.showModal === 'function'
    const background = nativeModal ? [] : [...document.body.children]
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element !== dialog)
      .map((element) => ({ element, inert: element.getAttribute('inert'), hidden: element.getAttribute('aria-hidden'), pointerEvents: element.style.pointerEvents }))
    const overflow = document.body.style.overflow
    function containFocus(event: FocusEvent) {
      if (!dialog.contains(event.target as Node)) dialog.focus()
    }
    if (nativeModal) dialog.showModal()
    else {
      // iOS 14–15.3 lacks showModal (the app still targets iOS 14).
      dialog.setAttribute('open', '')
      background.forEach(({ element }) => {
        element.setAttribute('inert', '')
        element.setAttribute('aria-hidden', 'true')
        element.style.pointerEvents = 'none'
      })
      document.body.style.overflow = 'hidden'
      document.addEventListener('focusin', containFocus)
    }
    if (cancelRef.current?.disabled) dialog.focus()
    else cancelRef.current?.focus()
    return () => {
      // AnimatePresence keeps us mounted during exit: retain modality until
      // the animation finishes, then restore focus to the launching control.
      if (nativeModal) dialog.close()
      else {
        dialog.removeAttribute('open')
        document.removeEventListener('focusin', containFocus)
        background.forEach(({ element, inert, hidden, pointerEvents }) => {
          if (inert === null) element.removeAttribute('inert')
          else element.setAttribute('inert', inert)
          if (hidden === null) element.removeAttribute('aria-hidden')
          else element.setAttribute('aria-hidden', hidden)
          element.style.pointerEvents = pointerEvents
        })
        document.body.style.overflow = overflow
      }
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  useLayoutEffect(() => {
    if (blocked) dialogRef.current?.focus()
    else if (document.activeElement === dialogRef.current) cancelRef.current?.focus()
  }, [blocked])

  function cancel() {
    if (!blocked) onCancel()
  }

  return createPortal(
    <motion.dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={detail ? `${messageId} ${detailId}` : messageId}
      aria-busy={loading}
      tabIndex={-1}
      className="fixed inset-0 m-0 p-0 w-full h-full max-w-none max-h-none border-none bg-black/70 backdrop:bg-transparent z-[300] flex items-center justify-center"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onClick={(e) => { if (e.target === e.currentTarget) cancel() }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && typeof e.currentTarget.showModal !== 'function') {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
        if (e.key !== 'Tab') return
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (!first) {
          e.preventDefault()
          e.currentTarget.focus()
        } else if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (document.activeElement === last || document.activeElement === e.currentTarget)) {
          e.preventDefault()
          first.focus()
        }
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <motion.div
        className="w-full max-w-[340px] bg-card border border-border-elevated rounded-xl p-5 mx-4 shadow-modal"
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
      >
        <div id={titleId} className={`text-[18px] font-bold mb-2 ${danger ? 'text-danger' : 'text-accent'}`}>
          {title}
        </div>
        <div id={messageId} className="text-[18px] text-text mb-1">{message}</div>
        {detail && <div id={detailId} className="text-[17px] text-muted mb-3">{detail}</div>}
        {!detail && <div className="mb-3" />}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={blocked}
            onClick={() => { if (!blocked) onConfirm() }}
            className={`flex-1 py-2.5 min-h-[44px] border-none rounded-lg cursor-pointer text-white text-[19px] font-semibold ${
              danger ? 'bg-danger' : 'bg-success'
            }`}
          >
            {confirmLabel}
          </button>
          <button
            ref={cancelRef}
            type="button"
            disabled={blocked}
            onClick={cancel}
            className="px-4 py-2.5 min-h-[44px] border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px]"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </motion.dialog>,
    document.body,
  )
}
