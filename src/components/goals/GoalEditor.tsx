import { useState, useEffect, useCallback, useId, useRef } from 'react'
import { motion } from 'framer-motion'
import { getDb } from '../../lib/db'
import { MAX_WEIGHT, MAX_REPS } from '../../lib/calc'
import { displayWeight, storedWeight, useWeightUnit } from '../../lib/units'
import { createLatestRequest } from '../../lib/history-stats'
import { ModalSheet } from '../ui/ModalSheet'
import { ExerciseSelect } from '../ui/ExerciseSelect'
import type { GoalType } from '../../types/goal'
import type { GoalWithProgress } from '../../hooks/useGoals'

interface GoalEditorProps {
  programId: string
  editingGoal: GoalWithProgress | null
  onSave: (exerciseId: string, goalType: GoalType, targetValue: number, deadline: string | null) => Promise<unknown>
  onUpdate: (goalId: string, updates: { targetValue?: number; deadline?: string | null }) => Promise<unknown>
  onClose: () => void
}

interface ExRow {
  id: string
  name: string
  day_name: string
  day_index: number
  exercise_index: number
}

function exerciseLabels(rows: ExRow[]): Map<string, string> {
  const nameCounts = new Map<string, number>()
  for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
  const baseLabels = rows.map((row) => {
    if ((nameCounts.get(row.name) ?? 0) === 1) return row.name
    const day = row.day_name.trim() || `Day ${row.day_index + 1}`
    return `${row.name} (${day})`
  })
  const labelCounts = new Map<string, number>()
  for (const label of baseLabels) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  return new Map(rows.map((row, index) => {
    const base = baseLabels[index]
    return [row.id, (labelCounts.get(base) ?? 0) > 1 ? `${base} · ${row.exercise_index + 1}` : base]
  }))
}

export function GoalEditor({ programId, editingGoal, onSave, onUpdate, onClose }: GoalEditorProps) {
  const [exercises, setExercises] = useState<ExRow[]>([])
  const [exerciseId, setExerciseId] = useState(editingGoal?.exerciseId ?? '')
  const [goalType, setGoalType] = useState<GoalType>(editingGoal?.goalType ?? 'e1rm')
  const unit = useWeightUnit()
  const initialTarget = editingGoal && (goalType === 'reps' ? editingGoal.targetValue : displayWeight(editingGoal.targetValue, unit))
  const [targetValue, setTargetValue] = useState(String(initialTarget ?? ''))
  const [deadline, setDeadline] = useState(editingGoal?.deadline ?? '')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exerciseLoading, setExerciseLoading] = useState(!editingGoal)
  const requests = useRef(createLatestRequest())
  const mounted = useRef(true)
  const titleId = useId()
  const labels = exerciseLabels(exercises)

  const loadExercises = useCallback(async () => {
    const request = requests.current.begin()
    setExerciseLoading(true)
    setLoadError(null)
    try {
      const db = await getDb()
      const rows = await db.select<ExRow[]>(
        `SELECT e.id, e.name, d.name AS day_name, d.day_index, e.exercise_index
         FROM exercises e
         JOIN days d ON e.day_id = d.id
         WHERE d.program_id = ? AND e.archived_at IS NULL
         ORDER BY d.day_index, e.exercise_index`,
        [programId],
      )
      if (!request.isCurrent()) return
      setExercises(rows)
      if (!editingGoal && rows.length > 0) setExerciseId(rows[0].id)
    } catch (err) {
      if (request.isCurrent()) {
        setExercises([])
        setLoadError(err instanceof Error ? err.message : 'Unable to load exercises')
      }
    } finally {
      if (request.isCurrent()) setExerciseLoading(false)
    }
  }, [programId, editingGoal])

  useEffect(() => {
    mounted.current = true
    if (editingGoal) {
      setExerciseLoading(false)
      return () => { mounted.current = false }
    }
    void loadExercises()
    return () => {
      mounted.current = false
      requests.current.invalidate()
    }
  }, [loadExercises, editingGoal])

  async function handleSubmit() {
    const val = Number(targetValue.replace(',', '.'))
    if (!Number.isFinite(val) || val <= 0 || !exerciseId) {
      setSaveError('Select an exercise and enter a positive target.')
      return
    }
    // A deadline-only edit must not round-trip a stored target through the display precision.
    const target = editingGoal && val === initialTarget
      ? editingGoal.targetValue
      : goalType === 'reps' ? Math.min(val, MAX_REPS) : Math.min(storedWeight(val, unit), MAX_WEIGHT)

    setSaving(true)
    setSaveError(null)
    try {
      if (editingGoal) {
        await onUpdate(editingGoal.id, { targetValue: target, deadline: deadline || null })
      } else {
        await onSave(exerciseId, goalType, target, deadline || null)
      }
      onClose()
    } catch (err) {
      if (mounted.current) setSaveError(err instanceof Error ? err.message : 'Unable to save goal')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const error = saveError ?? loadError

  return (
    <ModalSheet title={editingGoal ? 'Edit Goal' : 'New Goal'} labelledBy={titleId} busy={saving} onClose={onClose}>
      <motion.div
        className="w-full max-w-[400px] max-h-full overflow-y-auto overscroll-contain bg-card border border-border-elevated rounded-xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-modal"
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
      >
        <div className="flex justify-between items-center mb-4">
          <div id={titleId} className="text-[18px] font-bold text-accent">
            {editingGoal ? 'Edit Goal' : 'New Goal'}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close goal editor"
            className="bg-transparent border-none text-dim text-xl cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Exercise selector */}
        {!editingGoal && (
          <div className="mb-3">
            <label htmlFor="goal-exercise" className="text-[17px] text-muted block mb-1">Exercise</label>
            <ExerciseSelect
              id="goal-exercise"
              value={exerciseId}
              onChange={(e) => setExerciseId(e.target.value)}
              disabled={exerciseLoading || exercises.length === 0}
            >
              {exerciseLoading && <option>Loading exercises…</option>}
              {!exerciseLoading && exercises.length === 0 && <option value="">No exercises available</option>}
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>{labels.get(ex.id) ?? ex.name}</option>
              ))}
            </ExerciseSelect>
          </div>
        )}

        {/* Goal type */}
        {!editingGoal && (
          <div className="mb-3">
            <div className="text-[17px] text-muted mb-1">Goal Type</div>
            <div className="flex gap-1">
              {(['e1rm', 'weight', 'reps'] as GoalType[]).map((gt) => (
                <button
                  key={gt}
                  type="button"
                  onClick={() => setGoalType(gt)}
                  className={`flex-1 py-2.5 min-h-[44px] rounded text-[17px] border-none cursor-pointer ${
                    gt === goalType ? 'bg-accent text-bg' : 'bg-border text-muted'
                  }`}
                >
                  {gt === 'e1rm' ? 'Est 1RM' : gt === 'weight' ? 'Weight' : 'Reps'}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Target value */}
        <div className="mb-3">
          <label htmlFor="goal-target" className="text-[17px] text-muted block mb-1">
            Target ({goalType === 'reps' ? 'reps' : unit})
          </label>
          <input
            id="goal-target"
            type="text"
            inputMode="decimal"
            value={targetValue}
            onChange={(e) => setTargetValue(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            data-initial-focus
            className="w-full min-h-[44px] bg-bg border border-border-elevated rounded-lg text-accent p-2 text-[18px] font-mono focus:border-accent outline-none"
            placeholder={goalType === 'reps' ? 'e.g. 10' : unit === 'kg' ? 'e.g. 160' : 'e.g. 350'}
          />
        </div>

        {/* Deadline */}
        <div className="mb-4">
          <label htmlFor="goal-deadline" className="text-[17px] text-muted block mb-1">Deadline (optional)</label>
          <input
            id="goal-deadline"
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full min-h-[44px] bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] focus:border-accent outline-none"
          />
        </div>

        {error && <div role="alert" className="mb-3 text-danger text-[16px]">{error}</div>}
        {loadError && (
          <button
            type="button"
            onClick={() => void loadExercises()}
            className="mb-3 min-h-[44px] px-3 border border-border-elevated rounded-lg bg-transparent text-accent text-[16px]"
          >
            Retry
          </button>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={saving || exerciseLoading}
            onClick={handleSubmit}
            className="flex-1 py-2.5 min-h-[44px] border-none rounded-lg cursor-pointer bg-success text-white text-[19px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving…' : editingGoal ? 'Update' : 'Create Goal'}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2.5 min-h-[44px] border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </ModalSheet>
  )
}
