import { useState } from 'react'
import { motion } from 'framer-motion'
import type { ExerciseCategory } from '../../types/program'
import { CATEGORY_CONFIG } from '../../lib/constants'
import { displayWeight, storedWeight, useWeightUnit } from '../../lib/units'

export interface ExerciseFormData {
  name: string
  category: ExerciseCategory
  sets: number
  reps: number
  defaultWeight: number
  note: string
  isWave: boolean
  baseMax: number
}

interface ExerciseEditorProps {
  initial?: ExerciseFormData
  onSave: (data: ExerciseFormData) => void | Promise<void>
  onClose: () => void
}

const DEFAULT_DATA: ExerciseFormData = {
  name: '',
  category: 'acc',
  sets: 3,
  reps: 10,
  defaultWeight: 0,
  note: '',
  isWave: false,
  baseMax: 0,
}

export function ExerciseEditor({ initial, onSave, onClose }: ExerciseEditorProps) {
  const [data, setData] = useState<ExerciseFormData>(initial ?? DEFAULT_DATA)

  const unit = useWeightUnit()
  const [maxText, setMaxText] = useState<string | null>(null)
  const [weightText, setWeightText] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function readWeight(text: string | null, original: number) {
    if (text === null) return original
    const raw = text.trim().replace(',', '.')
    if (!raw) return 0
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(raw)) return NaN
    const value = Number(raw)
    // Never round-trip an unchanged value through a rounded metric display.
    return value === displayWeight(original, unit) ? original : storedWeight(value, unit)
  }

  async function handleSubmit() {
    const trimmedName = data.name.trim().slice(0, 100)
    if (!trimmedName) return setError('Enter an exercise name.')
    const baseMax = data.isWave ? readWeight(maxText, data.baseMax) : data.baseMax
    const defaultWeight = data.isWave ? data.defaultWeight : readWeight(weightText, data.defaultWeight)
    if (data.isWave && (!Number.isFinite(baseMax) || baseMax <= 0)) {
      return setError('Enter a training max greater than zero.')
    }
    if (!data.isWave && (!Number.isFinite(defaultWeight) || defaultWeight < 0)) {
      return setError('Enter a valid weight or leave it blank for bodyweight.')
    }
    if (!data.isWave && (data.sets <= 0 || data.reps <= 0)) {
      return setError('Enter positive sets and reps.')
    }
    setError(null)
    setSaving(true)
    try {
      await onSave({
        ...data,
        baseMax,
        defaultWeight,
        name: trimmedName,
        note: data.note.trim().slice(0, 500),
      })
    } catch (cause) {
      setError(`Could not save exercise: ${cause instanceof Error ? cause.message : String(cause)}`)
      setSaving(false)
    }
  }

  return (
    <motion.div
      className="fixed inset-0 bg-black/70 z-[200] flex items-center justify-center"
      onClick={(e) => { if (!saving && e.target === e.currentTarget) onClose() }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <motion.div
        role="dialog"
        aria-label={initial ? 'Edit Exercise' : 'Add Exercise'}
        className="w-full max-w-[420px] max-h-[90%] overflow-y-auto bg-card border border-border-elevated rounded-xl p-5 shadow-modal"
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
      >
        <div className="flex justify-between items-center mb-4">
          <div className="text-[18px] font-bold text-accent">
            {initial ? 'Edit Exercise' : 'Add Exercise'}
          </div>
          <button onClick={onClose} disabled={saving} aria-label="Close" className="bg-transparent border-none text-dim text-xl cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center">
            x
          </button>
        </div>

        {/* Name */}
        <div className="mb-3">
          <label htmlFor="exercise-name" className="text-[17px] text-muted block mb-1">Name</label>
          <input
            id="exercise-name"
            type="text"
            value={data.name}
            onChange={(e) => setData({ ...data, name: e.target.value })}
            maxLength={100}
            className="w-full bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[19px] focus:border-accent outline-none"
            placeholder="e.g. Bench Press"
            autoFocus
          />
        </div>

        {/* Category */}
        <div className="mb-3">
          <label className="text-[17px] text-muted block mb-1">Category</label>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(CATEGORY_CONFIG) as ExerciseCategory[]).map((cat) => (
              <button
                key={cat}
                onClick={() => setData({ ...data, category: cat })}
                className={`flex-1 py-2.5 min-h-[44px] rounded text-[16px] border-none cursor-pointer ${
                  cat === data.category ? 'font-bold text-bg' : 'bg-border text-muted'
                }`}
                style={
                  cat === data.category
                    ? { background: CATEGORY_CONFIG[cat].badge }
                    : undefined
                }
              >
                {CATEGORY_CONFIG[cat].label}
              </button>
            ))}
          </div>
        </div>

        {/* Wave toggle */}
        <label className="mb-3 min-h-[44px] flex items-center gap-2 text-[17px] text-muted cursor-pointer">
          <input
            type="checkbox"
            checked={data.isWave}
            onChange={(e) => {
              setError(null)
              setData({ ...data, isWave: e.target.checked, sets: data.sets || 3, reps: data.reps || 5 })
            }}
            className="accent-accent"
            id="wave-toggle"
          />
          Wave-loaded (auto-generates sets from percentages)
        </label>

        {data.isWave ? (
          /* Wave base max */
          <div className="mb-3">
            <label htmlFor="training-max" className="text-[17px] text-muted block mb-1">Training Max ({unit})</label>
            <input
              id="training-max"
              type="text"
              inputMode="decimal"
              value={maxText ?? (displayWeight(data.baseMax, unit) || '')}
              onChange={(e) => setMaxText(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full bg-bg border border-border-elevated rounded-lg text-accent p-2 text-[18px] font-mono focus:border-accent outline-none"
              placeholder={unit === 'kg' ? 'e.g. 142.5' : 'e.g. 315'}
            />
            <div className="text-[16px] text-faint mt-1">
              Wave percentages use this training max to calculate your sets.
            </div>
          </div>
        ) : (
          /* Standard sets/reps/weight */
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div>
              <label className="text-[17px] text-muted block mb-1">Sets</label>
              <input
                type="text"
                inputMode="decimal"
                value={data.sets}
                onChange={(e) => setData({ ...data, sets: parseInt(e.target.value) || 0 })}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] font-mono focus:border-accent outline-none"
              />
            </div>
            <div>
              <label className="text-[17px] text-muted block mb-1">Reps</label>
              <input
                type="text"
                inputMode="decimal"
                value={data.reps}
                onChange={(e) => setData({ ...data, reps: parseInt(e.target.value) || 0 })}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] font-mono focus:border-accent outline-none"
              />
            </div>
            <div>
              <label htmlFor="exercise-weight" className="text-[17px] text-muted block mb-1">Weight ({unit})</label>
              <input
                id="exercise-weight"
                type="text"
                inputMode="decimal"
                value={weightText ?? (displayWeight(data.defaultWeight, unit) || '')}
                onChange={(e) => setWeightText(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-bg border border-border-elevated rounded-lg text-accent p-2 text-[18px] font-mono focus:border-accent outline-none"
              />
            </div>
          </div>
        )}

        {/* Note */}
        <div className="mb-4">
          <label className="text-[17px] text-muted block mb-1">Note (optional)</label>
          <input
            type="text"
            value={data.note}
            onChange={(e) => setData({ ...data, note: e.target.value })}
            maxLength={500}
            className="w-full bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] focus:border-accent outline-none"
            placeholder="Form cues, tips..."
          />
        </div>

        {error && <div role="alert" className="text-danger text-[16px] mb-3">{error}</div>}

        {/* Actions */}
        <div className="flex gap-2">
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="flex-1 py-2.5 border-none rounded-lg cursor-pointer bg-success text-white text-[19px] font-semibold"
          >
            {initial ? 'Save Changes' : 'Add Exercise'}
          </button>
          <button
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2.5 border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px]"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
