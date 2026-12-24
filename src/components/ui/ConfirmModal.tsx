import { useId } from 'react'
import { ModalSheet } from './ModalSheet'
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
  const titleId = useId()
  const messageId = useId()
  const detailId = useId()
  const isPresent = useIsPresent()
  const blocked = loading || !isPresent

  return createPortal(
    <ModalSheet
      title={title}
      labelledBy={titleId}
      describedBy={detail ? `${messageId} ${detailId}` : messageId}
      busy={loading}
      onClose={onCancel}
      centered
    >
      <motion.div
        className="w-full max-w-[340px] max-h-full overflow-y-auto bg-card border border-border-elevated rounded-xl p-5 mx-4 shadow-modal"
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
            data-initial-focus
            type="button"
            disabled={blocked}
            onClick={() => { if (!blocked) onCancel() }}
            className="px-4 py-2.5 min-h-[44px] border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px]"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </ModalSheet>,
    document.body,
  )
}
