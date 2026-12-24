import { useRef, useState } from 'react'
import type { ComputedSet } from '../../lib/wave'
import type { SetLogState } from '../../hooks/useWorkoutLog'
import { calculatePlates, MAX_REPS, MAX_WEIGHT } from '../../lib/calc'
import { displayWeight, storedWeight, useWeightUnit } from '../../lib/units'
import { hapticLight } from '../../lib/haptics'
import type { movement } from '../../lib/athletic'

interface SetRowProps {
  mode: ReturnType<typeof movement>
  plus?: boolean
  set: ComputedSet | { index: number; label: string; weight: number; reps: number; isWarmup: false; isBackoff: false }
  exerciseId: string
  categoryBadge: string
  logState?: SetLogState
  barWeight: number
  availablePlates: number[]
  onWeightChange: (exerciseId: string, setIndex: number, value: string) => void
  onRepsChange: (exerciseId: string, setIndex: number, value: string) => void
  onToggleComplete: (exerciseId: string, setIndex: number, defaultWeight?: number, defaultReps?: number) => void
  onClear: (exerciseId: string, setIndex: number) => void
}

export function SetRow({
  mode,
  plus,
  set,
  exerciseId,
  categoryBadge,
  logState,
  barWeight,
  availablePlates,
  onWeightChange,
  onRepsChange,
  onToggleComplete,
  onClear,
}: SetRowProps) {
  const [confirmClear, setConfirmClear] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [repsDraft, setRepsDraft] = useState<string | null>(null)
  const unit = useWeightUnit()
  const unitName = unit === 'kg' ? 'kilograms' : 'pounds'

  const isCompleted = logState?.isCompleted ?? false
  const weight = mode?.repsOnly ? 0 : logState?.weight ?? set.weight
  const initialWeight = useRef(weight)
  const displayReps = logState?.reps ?? set.reps
  const hasData = logState !== undefined && (logState.weight != null || logState.reps != null)
  const plateTarget = displayWeight(weight, unit)

  if (confirmClear) {
    return (
      <div className="relative mb-0.5">
        <div className="flex items-center justify-center gap-2 p-[5px_6px] rounded-[5px] bg-danger/[0.09]">
          <span className="text-[17px] text-danger font-semibold">Clear?</span>
          <button
            onClick={() => {
              onClear(exerciseId, set.index)
              setDraft(null)
              setRepsDraft(null)
              setConfirmClear(false)
            }}
            className="bg-danger border-none rounded-[5px] text-white px-3 py-1 text-[17px] font-semibold cursor-pointer min-h-[44px]"
          >
            Yes
          </button>
          <button
            onClick={() => setConfirmClear(false)}
            className="bg-border border-none rounded-[5px] text-muted px-2.5 py-1 text-[17px] cursor-pointer min-h-[44px]"
          >
            No
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mb-0.5">
      <div
        className={`flex items-center gap-1.5 p-[5px_6px] rounded-[5px] transition-all ${
          isCompleted ? 'bg-success/[0.07]' : 'bg-card'
        } ${set.isWarmup ? 'opacity-65' : ''}`}
      >
        {/* Checkbox */}
        <button
          type="button"
          aria-pressed={isCompleted}
          aria-label={`${isCompleted ? 'Mark incomplete' : 'Mark complete'}: set ${set.label}`}
          onClick={() => {
            hapticLight()
            setDraft(null)
            setRepsDraft(null)
            onToggleComplete(exerciseId, set.index, weight, displayReps)
          }}
          className={`min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer shrink-0`}
        >
          <span className={`w-7 h-7 rounded-[5px] border-[1.5px] flex items-center justify-center text-[19px] ${
            isCompleted
              ? 'border-success bg-success/[0.19] text-success'
              : 'border-border-elevated bg-transparent text-transparent'
          }`}>
            ✓
          </span>
        </button>

        {/* Label */}
        <span
          className={`text-[16px] font-bold w-[22px] text-center shrink-0 ${
            set.isWarmup
              ? 'text-faint'
              : set.isBackoff
                ? 'text-superset'
                : `text-[${categoryBadge}]`
          }`}
          style={{ color: set.isWarmup ? undefined : set.isBackoff ? undefined : categoryBadge }}
        >
          {set.label}
        </span>

        {/* Weight input */}
        {mode?.repsOnly ? <span className="flex-1 text-muted">Reps</span> : <>
        <div className="min-w-0 flex-1 flex items-center gap-0.5">
          {mode?.bodyweight && <button disabled={isCompleted}
            onClick={() => { setDraft(null); onWeightChange(exerciseId, set.index, '0') }}
            className="min-h-[44px] min-w-[44px] text-muted aria-pressed:text-accent active:text-accent"
            aria-pressed={weight === 0}>BW</button>}
          <input
            aria-label={`${mode?.bodyweight ? 'Added' : 'Weight in'} ${unitName}`}
            type="text"
            inputMode="decimal"
            value={draft ?? displayWeight(weight, unit)}
            onChange={(e) => {
              const text = e.target.value.replace(',', '.')
              if (!/^\d*\.?\d{0,2}$/.test(text)) return
              let value = mode.bodyweight ? '0' : ''
              if (text !== '' && text !== '.') {
                const input = Number(text)
                if (!Number.isFinite(input)) return
                const lb = input === displayWeight(initialWeight.current, unit)
                  ? initialWeight.current : storedWeight(input, unit)
                if (lb > MAX_WEIGHT) return
                value = String(lb)
              }
              setDraft(text)
              onWeightChange(exerciseId, set.index, value)
            }}
            onBlur={() => setDraft(null)}
            onFocus={(e) => { initialWeight.current = weight; e.currentTarget.select() }}
            readOnly={isCompleted}
            className={`min-w-0 w-full min-h-[44px] bg-bg border border-border rounded px-1.5 py-2 text-[18px] font-mono text-right outline-none ${
              isCompleted ? 'text-success opacity-60' : 'text-bright focus:border-accent'
            }`}
          />
          <span className="text-[11px] text-muted shrink-0">{unit}</span>
        </div>

        <span className="text-faint text-[17px]">×</span>
        </>}

        {/* Reps input */}
        <div className="w-[50px] flex items-center gap-0.5">
          <input
            aria-label={mode?.eachSide ? 'Reps per side' : 'Reps'}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={3}
            value={repsDraft ?? (displayReps ?? '')}
            onChange={(e) => {
              const text = e.target.value
              if (!/^\d{0,3}$/.test(text) || Number(text) > MAX_REPS) return
              setRepsDraft(text)
              onRepsChange(exerciseId, set.index, text)
            }}
            onBlur={() => setRepsDraft(null)}
            onFocus={(e) => e.currentTarget.select()}
            readOnly={isCompleted}
            className={`w-full min-h-[44px] bg-bg border border-border rounded px-1.5 py-2 text-[18px] font-mono text-right outline-none ${
              isCompleted ? 'text-success opacity-60' : 'text-bright focus:border-accent'
            }`}
          />
        </div>

        {/* Badges */}
        {plus && <span className="text-accent">{set.reps}+</span>}
        {set.isWarmup && <span className="text-[8px] text-faint tracking-wider">WU</span>}
        {set.isBackoff && <span className="text-[8px] text-superset tracking-wider">BO</span>}

        {/* Clear button */}
        {(hasData || isCompleted) && (
          <button
            type="button"
            aria-label={`Clear set ${set.label}`}
            onClick={() => setConfirmClear(true)}
            className="bg-transparent border-none cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center text-[17px] text-faint shrink-0 leading-none opacity-50 hover:opacity-100 active:opacity-100"
          >
            ✕
          </button>
        )}
      </div>
      {mode.barbell && plateTarget > barWeight && (() => {
        const plates = calculatePlates(plateTarget, barWeight, availablePlates, unit)
        if (plates.length === 0) return <div className="pl-[58px] pb-1 text-xs text-muted">No exact plate combination</div>
        return (
          <div className="flex flex-wrap items-center gap-1 pl-[58px] pb-1">
            {plates.map((plate, i) => (
              <span key={i} className="px-1 py-0.5 bg-border rounded text-[13px] text-text font-mono">
                {plate}
              </span>
            ))}
            <span className="text-[11px] text-muted ml-0.5">{unit} per side</span>
          </div>
        )
      })()}
    </div>
  )
}
