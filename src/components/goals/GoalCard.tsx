import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { ConfirmModal } from '../ui/ConfirmModal'
import { displayWeight, useWeightUnit } from '../../lib/units'
import { localDateKey } from '../../lib/history-stats'
import type { GoalWithProgress } from '../../hooks/useGoals'

interface GoalCardProps {
  goal: GoalWithProgress
  onEdit: (goal: GoalWithProgress) => void
  onDelete: (goalId: string) => void
}

const GOAL_TYPE_LABELS = { e1rm: 'Est 1RM', weight: 'Weight', reps: 'Reps' }

function formatGoalDate(value: string): string {
  let normalized = value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) normalized = `${value}T00:00:00`
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)) {
    normalized = `${value.replace(' ', 'T')}Z`
  }
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString()
}

export function GoalCard({ goal, onEdit, onDelete }: GoalCardProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const unit = useWeightUnit()
  const reps = goal.goalType === 'reps'
  const current = reps ? goal.currentValue : displayWeight(goal.currentValue, unit)
  const target = reps ? goal.targetValue : displayWeight(goal.targetValue, unit)
  const isAchieved = !!goal.achievedAt
  const isPastDeadline = goal.deadline && !isAchieved && goal.deadline < localDateKey(new Date())

  return (
    <div
      className={`border rounded-lg p-3 shadow-card ${
        isAchieved
          ? 'border-accent bg-accent/[0.06]'
          : isPastDeadline
            ? 'border-danger bg-danger/[0.06]'
            : 'border-border-elevated bg-card'
      }`}
    >
      <div className="flex justify-between items-start mb-2">
        <div>
          <div className="text-[19px] font-semibold text-bright">{goal.exerciseName}</div>
          <div className="text-[16px] text-faint">
            {GOAL_TYPE_LABELS[goal.goalType]} target
          </div>
        </div>
        {isAchieved && <span className="text-[18px]">&#x2B50;</span>}
      </div>

      {/* Progress bar */}
      <div className="mb-2">
        <div className="flex justify-between text-[16px] mb-1">
          <span className="text-muted">
            {current} / {target} {reps ? 'reps' : unit}
          </span>
          <span className={`font-bold ${isAchieved ? 'text-accent' : 'text-muted'}`}>
            {goal.progress}%
          </span>
        </div>
        <div className="w-full h-1.5 bg-bg rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${isAchieved ? 'bg-accent' : 'bg-success'}`}
            style={{ width: `${Math.min(100, goal.progress)}%` }}
          />
        </div>
      </div>

      {isAchieved ? (
        <div className="text-[16px] mb-2 text-accent">
          Achieved: {formatGoalDate(goal.achievedAt!)}
        </div>
      ) : goal.deadline ? (
        <div className={`text-[16px] mb-2 ${isPastDeadline ? 'text-danger' : 'text-faint'}`}>
          {isPastDeadline ? 'Past deadline' : 'Deadline'}: {formatGoalDate(goal.deadline)}
        </div>
      ) : null}

      {/* Actions */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onEdit(goal)}
          className="text-[16px] text-muted bg-transparent border border-border rounded px-3 py-2 min-h-[44px] cursor-pointer hover:text-bright active:text-bright"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="text-[16px] text-faint bg-transparent border border-border rounded px-3 py-2 min-h-[44px] cursor-pointer hover:text-danger active:text-danger"
        >
          Delete
        </button>
      </div>

      <AnimatePresence>
      {showDeleteConfirm && (
        <ConfirmModal
          title="Delete Goal?"
          message={`Delete the ${goal.exerciseName} ${GOAL_TYPE_LABELS[goal.goalType]} goal?`}
          detail="This cannot be undone."
          confirmLabel="Delete"
          danger
          onConfirm={() => { setShowDeleteConfirm(false); onDelete(goal.id) }}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
      </AnimatePresence>
    </div>
  )
}
