import { useState, useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useGoals, type GoalWithProgress } from '../../hooks/useGoals'
import { GoalCard } from './GoalCard'
import { GoalEditor } from './GoalEditor'

interface GoalsViewProps {
  programId: string
}

export function GoalsView({ programId }: GoalsViewProps) {
  const { goals, loading, error, createGoal, updateGoal, deleteGoal, checkAchievements, retry } = useGoals(programId)
  const [showEditor, setShowEditor] = useState(false)
  const [editingGoal, setEditingGoal] = useState<GoalWithProgress | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Reconcile on open. The hook catches DB failures and exposes retryable state;
  // this effect must never leave an unhandled rejection on the fatal overlay.
  useEffect(() => {
    let mounted = true
    void checkAchievements().then((achieved) => {
      if (!mounted || achieved.length === 0) return
      setToast(`Goal achieved: ${achieved.map((goal) => goal.exerciseName).join(', ')}!`)
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => {
        if (mounted) setToast(null)
      }, 4000)
    }).catch(() => undefined)
    return () => {
      mounted = false
      clearTimeout(toastTimer.current)
    }
  }, [checkAchievements])

  async function handleRetry() {
    setRetrying(true)
    try {
      await retry()
    } catch {
      // The hook exposes retryable failures through its error state.
    } finally {
      setRetrying(false)
    }
  }

  const activeGoals = goals.filter((g) => !g.achievedAt)
  const achievedGoals = goals.filter((g) => g.achievedAt)

  return (
    <div className="px-4 py-4">
      <div className="flex justify-between items-center mb-4">
        <div className="text-[17px] font-semibold text-accent">STRENGTH GOALS</div>
        <button
          type="button"
          onClick={() => { setEditingGoal(null); setShowEditor(true) }}
          className="min-h-[44px] text-[17px] bg-success text-white border-none rounded-md px-3 py-1.5 cursor-pointer active:opacity-80"
        >
          + New Goal
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-3 p-3 bg-danger/[0.08] border border-danger rounded-lg">
          <div className="text-danger text-[16px] mb-2">{error}</div>
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={retrying}
            className="min-h-[44px] px-3 border border-danger rounded-lg bg-transparent text-danger text-[16px] disabled:opacity-50"
          >
            {retrying ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {/* Toast */}
      <AnimatePresence>
      {toast && (
        <motion.div
          role="status"
          className="mb-3 p-2.5 bg-accent/[0.125] border border-accent rounded-lg text-[18px] text-accent text-center font-semibold"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
        >
          {toast}
        </motion.div>
      )}
      </AnimatePresence>

      {loading && <div className="text-center py-8 text-muted text-[17px]">Loading goals...</div>}

      {!loading && !error && goals.length === 0 && (
        <div className="text-center py-12">
          <div className="text-accent mb-2"><svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg></div>
          <div className="text-muted text-base mb-1">No goals yet</div>
          <div className="text-faint text-[17px]">Set a strength target to track your progress.</div>
        </div>
      )}

      {/* Active goals */}
      {activeGoals.length > 0 && (
        <div className="mb-4">
          <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">ACTIVE</div>
          <div className="grid grid-cols-1 gap-2">
            {activeGoals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onEdit={(g) => { setEditingGoal(g); setShowEditor(true) }}
                onDelete={deleteGoal}
              />
            ))}
          </div>
        </div>
      )}

      {/* Achieved goals */}
      {achievedGoals.length > 0 && (
        <div>
          <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">ACHIEVED</div>
          <div className="grid grid-cols-1 gap-2">
            {achievedGoals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onEdit={(g) => { setEditingGoal(g); setShowEditor(true) }}
                onDelete={deleteGoal}
              />
            ))}
          </div>
        </div>
      )}

      {/* Editor modal */}
      <AnimatePresence>
      {showEditor && (
        <GoalEditor
          programId={programId}
          editingGoal={editingGoal}
          onSave={createGoal}
          onUpdate={updateGoal}
          onClose={() => setShowEditor(false)}
        />
      )}
      </AnimatePresence>
    </div>
  )
}
