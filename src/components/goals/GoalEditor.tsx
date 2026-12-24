import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { getDb } from '../../lib/db'
import { MAX_WEIGHT, MAX_REPS } from '../../lib/calc'
import { displayWeight, storedWeight, useWeightUnit } from '../../lib/units'
import type { GoalType } from '../../types/goal'
import type { GoalWithProgress } from '../../hooks/useGoals'

interface GoalEditorProps {
  programId: string
  editingGoal: GoalWithProgress | null
  onSave: (exerciseId: string, goalType: GoalType, targetValue: number, deadline: string | null) => void
  onUpdate: (goalId: string, updates: { targetValue?: number; deadline?: string | null }) => void
  onClose: () => void
}

interface ExRow {
  id: string
  name: string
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
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadExercises() {
      const db = await getDb()
      const rows = await db.select<ExRow[]>(
        `SELECT e.id, e.name FROM exercises e
         JOIN days d ON e.day_id = d.id
         WHERE d.program_id = ? AND e.archived_at IS NULL
         ORDER BY d.day_index, e.exercise_index`,
        [programId],
      )
      setExercises(rows)
      if (!editingGoal && rows.length > 0) {
        setExerciseId(rows[0].id)
      }
    }
    loadExercises()
  }, [programId, editingGoal])

  async function handleSubmit() {
    const val = Number(targetValue.replace(',', '.'))
    if (!Number.isFinite(val) || val <= 0 || !exerciseId) {
      setError('Select an exercise and enter a positive target.')
      return
    }
    // A deadline-only edit must not round-trip a stored target through the display precision.
    const target = editingGoal && val === initialTarget
      ? editingGoal.targetValue
      : goalType === 'reps' ? Math.min(val, MAX_REPS) : Math.min(storedWeight(val, unit), MAX_WEIGHT)

    setSaving(true)
    setError(null)
    try {
      if (editingGoal) {
        await onUpdate(editingGoal.id, { targetValue: target, deadline: deadline || null })
      } else {
        await onSave(exerciseId, goalType, target, deadline || null)
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save goal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <motion.div
      className="fixed inset-0 bg-black/70 z-[200] flex items-center justify-center"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <motion.div
        className="w-full max-w-[400px] bg-card border border-border-elevated rounded-xl p-5 shadow-modal"
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
      >
        <div className="flex justify-between items-center mb-4">
          <div className="text-[18px] font-bold text-accent">
            {editingGoal ? 'Edit Goal' : 'New Goal'}
          </div>
          <button onClick={onClose} className="bg-transparent border-none text-dim text-xl cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center">
            x
          </button>
        </div>

        {/* Exercise selector */}
        {!editingGoal && (
          <div className="mb-3">
            <label className="text-[17px] text-muted block mb-1">Exercise</label>
            <select
              value={exerciseId}
              onChange={(e) => setExerciseId(e.target.value)}
              className="w-full min-h-[44px] bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px]"
            >
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Goal type */}
        {!editingGoal && (
          <div className="mb-3">
            <label className="text-[17px] text-muted block mb-1">Goal Type</label>
            <div className="flex gap-1">
              {(['e1rm', 'weight', 'reps'] as GoalType[]).map((gt) => (
                <button
                  key={gt}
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
            className="w-full min-h-[44px] bg-bg border border-border-elevated rounded-lg text-accent p-2 text-[18px] font-mono focus:border-accent outline-none"
            placeholder={goalType === 'reps' ? 'e.g. 10' : unit === 'kg' ? 'e.g. 160' : 'e.g. 350'}
            autoFocus
          />
        </div>

        {/* Deadline */}
        <div className="mb-4">
          <label className="text-[17px] text-muted block mb-1">Deadline (optional)</label>
          <input
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full min-h-[44px] bg-bg border border-border-elevated rounded-lg text-bright p-2 text-[18px] focus:border-accent outline-none"
          />
        </div>

        {error && <div role="alert" className="mb-3 text-danger text-[16px]">{error}</div>}
        <div className="flex gap-2">
          <button
            disabled={saving}
            onClick={handleSubmit}
            className="flex-1 py-2.5 border-none rounded-lg cursor-pointer bg-success text-white text-[19px] font-semibold"
          >
            {editingGoal ? 'Update' : 'Create Goal'}
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2.5 border border-border-elevated rounded-lg cursor-pointer bg-transparent text-muted text-[19px]"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
