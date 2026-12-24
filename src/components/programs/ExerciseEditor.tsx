import { useState } from 'react'
import type { ExerciseCategory } from '../../types/program'
import { CATEGORY_CONFIG } from '../../lib/constants'
import { displayWeight, storedWeight, useWeightUnit } from '../../lib/units'
import { validateExerciseBounds } from '../../lib/exercise-limits'
import { ModalSheet } from '../ui/ModalSheet'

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
  const [setsText, setSetsText] = useState<string | null>(null)
  const [repsText, setRepsText] = useState<string | null>(null)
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

  function readCount(text: string | null, original: number) {
    if (text === null) return original
    const raw = text.trim()
    if (!/^\d+$/.test(raw)) return NaN
    return Number(raw)
  }

  async function handleSubmit() {
    const trimmedName = data.name.trim().slice(0, 100)
    if (!trimmedName) return setError('Enter an exercise name.')
    const baseMax = data.isWave ? readWeight(maxText, data.baseMax) : data.baseMax
    const defaultWeight = data.isWave ? data.defaultWeight : readWeight(weightText, data.defaultWeight)
    const sets = data.isWave ? data.sets : readCount(setsText, data.sets)
    const reps = data.isWave ? data.reps : readCount(repsText, data.reps)
    const next = { ...data, sets, reps, baseMax, defaultWeight, name: trimmedName, note: data.note.trim().slice(0, 500) }
    const problem = validateExerciseBounds(next, unit)
    if (problem) return setError(problem)
    setError(null)
    setSaving(true)
    try {
      await onSave(next)
    } catch (cause) {
      setError(`Could not save exercise: ${cause instanceof Error ? cause.message : String(cause)}`)
      setSaving(false)
    }
  }

  return (
    <ModalSheet title={initial ? 'Edit Exercise' : 'Add Exercise'} onClose={onClose} busy={saving}>
      <div className="w-full max-w-[420px] max-h-full overflow-y-auto bg-card border border-border-elevated rounded-xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-modal">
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
              <label htmlFor="exercise-sets" className="text-[17px] text-muted block mb-1">Sets</label>
              <input
                id="exercise-sets"
                type="text"
                inputMode="numeric"
                value={setsText ?? String(data.sets)}
                onChange={(e) => {
                  if (/^\d*$/.test(e.target.value)) setSetsText(e.target.value)
                }}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] font-mono focus:border-accent outline-none"
              />
            </div>
            <div>
              <label htmlFor="exercise-reps" className="text-[17px] text-muted block mb-1">Reps</label>
              <input
                id="exercise-reps"
                type="text"
                inputMode="numeric"
                value={repsText ?? String(data.reps)}
                onChange={(e) => {
                  if (/^\d*$/.test(e.target.value)) setRepsText(e.target.value)
                }}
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
          <label htmlFor="exercise-note" className="text-[17px] text-muted block mb-1">Note (optional)</label>
          <input
            id="exercise-note"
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
      </div>
    </ModalSheet>
  )
}
