import { useState, useEffect, useCallback, useRef } from 'react'
import { motion } from 'framer-motion'
import { ModalSheet } from '../ui/ModalSheet'
import { createLatestRequest } from '../../lib/history-stats'
import type { NoteEntry } from '../../hooks/useNotes'

interface NoteModalProps {
  type: 'workout' | 'exercise'
  title: string
  subtitle: string
  currentNote: string
  onSave: (note: string) => Promise<void>
  onClose: () => void
  loadPreviousNotes: () => Promise<NoteEntry[]>
}

export function NoteModal({
  type,
  title,
  subtitle,
  currentNote,
  onSave,
  onClose,
  loadPreviousNotes,
}: NoteModalProps) {
  const [text, setText] = useState(currentNote)
  const [previousNotes, setPreviousNotes] = useState<NoteEntry[]>([])
  const [previousError, setPreviousError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const mounted = useRef(true)
  const requests = useRef(createLatestRequest())

  const loadPrevious = useCallback(async () => {
    const request = requests.current.begin()
    setPreviousError(null)
    try {
      const notes = await loadPreviousNotes()
      if (request.isCurrent()) setPreviousNotes(notes)
    } catch (cause) {
      if (!request.isCurrent()) return
      setPreviousNotes([])
      setPreviousError(cause instanceof Error ? cause.message : 'Unable to load previous notes')
    }
  }, [loadPreviousNotes])

  useEffect(() => {
    mounted.current = true
    void loadPrevious()
    return () => {
      mounted.current = false
      requests.current.invalidate()
    }
  }, [loadPrevious])

  async function handleSave() {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setSaveError(null)
    try {
      await onSave(text)
      if (mounted.current) onClose()
    } catch (cause) {
      if (mounted.current) {
        setSaveError(cause instanceof Error ? cause.message : 'Unable to save note')
      }
    } finally {
      savingRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  const error = saveError ?? previousError
  const blocked = saving

  return (
    <ModalSheet title={title} busy={blocked} onClose={onClose}>
      <motion.div
        className="w-full max-w-[500px] max-h-full overflow-y-auto break-words bg-card border-t-2 border-accent rounded-t-2xl p-4 pb-[calc(24px+env(safe-area-inset-bottom))] shadow-modal"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
      >
        <div className="flex justify-between items-center mb-3">
          <div>
            <div className="text-[19px] font-bold text-accent">{title}</div>
            <div className="text-[17px] text-dim mt-0.5">{subtitle}</div>
          </div>
          <button
            aria-label="Close notes"
            onClick={onClose}
            disabled={blocked}
            className="bg-transparent border-none text-dim text-xl cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            ×
          </button>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          placeholder={
            type === 'workout'
              ? "How'd the session go? Energy, sleep, anything to remember..."
              : 'Notes for this exercise — form cues, repeat weight, etc.'
          }
          data-initial-focus
          aria-label={title}
          disabled={blocked}
          className="w-full min-h-[100px] bg-bg border border-border-elevated rounded-lg text-bright p-3 text-[18px] resize-y leading-relaxed focus:border-accent outline-none"
        />

        {error && (
          <div role="alert" className="mt-2 text-danger text-[16px]">
            {error}
          </div>
        )}

        {previousNotes.length > 0 && (
          <div className="mt-2.5">
            <div className="text-[16px] text-dim font-semibold tracking-wider mb-1.5">
              {type === 'workout' ? 'PREVIOUS SESSIONS' : 'PREVIOUS NOTES'}
            </div>
            {previousNotes.map((n) => {
              const label = n.blockNum != null && n.weekIndex != null
                ? (type === 'workout'
                    ? `Block ${n.blockNum} · Week ${n.weekIndex + 1}`
                    : `B${n.blockNum} W${n.weekIndex + 1}`)
                : ''
              return (
                <div
                  key={n.id}
                  className="p-[6px_8px] bg-bg rounded-md mb-1 border-l-2 border-border-elevated"
                >
                  <span className="text-[9px] text-faint font-bold">{label}</span>
                  <div className="text-[17px] text-muted mt-0.5">{n.note}</div>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex gap-2 mt-3">
          <button
            onClick={() => { void handleSave() }}
            disabled={blocked}
            className="flex-1 py-2.5 border-none rounded-lg cursor-pointer bg-success text-white text-[19px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button
            onClick={onClose}
            disabled={blocked}
            className="px-4 py-2.5 border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </ModalSheet>
  )
}