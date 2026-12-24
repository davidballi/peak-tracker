import { useMemo, useCallback, useState, useRef, useEffect } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { DayWithExercises, ExerciseWithWave } from '../../types/program'
import { useWorkoutLog } from '../../hooks/useWorkoutLog'
import { useNotes } from '../../hooks/useNotes'
import { useSettings } from '../../hooks/useSettings'
import { getDb } from '../../lib/db'
import { hapticMedium } from '../../lib/haptics'
import { adoptedDefaultWeight } from '../../lib/default-weight'
import { ATHLETIC_ID, athleticSlots } from '../../lib/athletic'
import { DayTabs } from './DayTabs'
import { ProgressBar } from './ProgressBar'
import { ExerciseCard, getExerciseTotalSets } from './ExerciseCard'
import { WorkoutControls } from './WorkoutControls'
import { WorkoutTimer } from './WorkoutTimer'
import { NoteModal } from './NoteModal'
import { ConfirmModal } from '../ui/ConfirmModal'

interface WorkoutViewProps {
  sourceTemplateId?: string | null
  programId: string
  blockNum: number
  currentWeek: number
  currentDay: number
  cycle: number
  days: DayWithExercises[]
  waveExercises: ExerciseWithWave[]
  getEffectiveMax: (exerciseId: string) => number
  maxesLoading: boolean
  maxesError: string | null
  onSelectDay: (index: number) => void | Promise<void>
  onOpenSettings: () => void
  onWeekChange: (week: number) => void | Promise<void>
  onReload: () => void | Promise<void>
  onAdvanceWeek: () => void | Promise<void>
  onAdvanceBlock: () => void | Promise<void>
  onArchiveExercise: (exerciseId: string, dayId: string) => Promise<void>
  onSetDefaultWeight: (exerciseId: string, weight: number) => Promise<void>
}

export function WorkoutView(props: WorkoutViewProps) {
  const day = props.days[props.currentDay]
  if (!day) return (
    <div className="px-4 py-6 text-muted">
      <p>No workout days. Add a day in Programs to start training.</p>
      <button className="min-h-[44px] text-accent active:text-bright" onClick={props.onOpenSettings}>Settings</button>
    </div>
  )
  return <WorkoutViewContent key={`${day.id}:${props.blockNum}:${props.currentWeek}:${props.cycle}`} {...props} day={day} />
}

function WorkoutViewContent({
  sourceTemplateId,
  programId,
  blockNum,
  currentWeek,
  currentDay,
  cycle,
  days,
  waveExercises,
  getEffectiveMax,
  maxesLoading,
  maxesError,
  day,
  onSelectDay,
  onOpenSettings,
  onWeekChange,
  onReload,
  onAdvanceWeek,
  onAdvanceBlock,
  onArchiveExercise,
  onSetDefaultWeight,
}: WorkoutViewProps & { day: DayWithExercises }) {
  const { settings } = useSettings()

  const {
    workoutLogId,
    athleticWarmups,
    confirmWarmups,
    setLogs,
    getSetLog,
    upsertSetLog,
    toggleComplete,
    clearSet,
    getCompletionPercentage,
    loading,
    saving,
    error,
    retry,
    flush,
  } = useWorkoutLog(programId, day.id, blockNum, currentWeek, cycle)

  const actionRef = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const blocked = loading || maxesLoading || !!error || !!maxesError
  const performAction = useCallback(async (action: () => void | Promise<void>, flushFirst = true) => {
    if (actionRef.current || !mounted.current) return
    actionRef.current = true
    setBusy(true)
    setActionError(null)
    try {
      if (flushFirst) await flush()
      if (!mounted.current) return
      await action()
    } catch (cause) {
      if (mounted.current) setActionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      actionRef.current = false
      if (mounted.current) setBusy(false)
    }
  }, [flush])
  const runAction = useCallback(async (action: () => void | Promise<void>) => {
    if (blocked) return
    await performAction(action)
  }, [blocked, performAction])
  const retryLoading = useCallback(() => performAction(async () => {
    await retry()
    if (maxesError) await onReload()
  }, false), [performAction, retry, maxesError, onReload])

  const {
    exerciseNotes,
    workoutNote,
    loading: notesLoading,
    error: notesError,
    reload: reloadNotes,
    saveExerciseNote,
    saveWorkoutNote,
    getPreviousNotes,
    getPreviousWorkoutNotes,
  } = useNotes(workoutLogId)

  // Note modal state
  const [noteModal, setNoteModal] = useState<{
    type: 'workout' | 'exercise'
    exerciseId?: string
    exerciseName?: string
  } | null>(null)

  const [showBlockConfirm, setShowBlockConfirm] = useState(false)
  function requestAdvance() {
    if (currentWeek < 3) void runAction(onAdvanceWeek)
    else setShowBlockConfirm(true)
  }

  const labelledMaxes = useMemo(() => {
    const names = new Set<string>()
    const repeated = new Set<string>()
    for (const lift of waveExercises) {
      if (names.has(lift.name)) repeated.add(lift.name)
      names.add(lift.name)
    }
    if (!repeated.size) return waveExercises
    return waveExercises.map(lift => {
      if (!repeated.has(lift.name)) return lift
      const dayNumber = days.findIndex(item => item.id === lift.dayId) + 1
      return { ...lift, name: `${lift.name} · Day ${dayNumber}` }
    })
  }, [waveExercises, days])

  // Archive exercise confirmation
  const [pendingArchive, setPendingArchive] = useState<{
    id: string
    dayId: string
    name: string
    logCount: number
  } | null>(null)

  const confirmArchiveExercise = useCallback(async (exerciseId: string, exerciseName: string) => {
    const db = await getDb()
    const logs = await db.select<Array<{ cnt: number }>>(
      `SELECT COUNT(*) as cnt FROM set_logs WHERE exercise_id = ?`,
      [exerciseId],
    )
    setPendingArchive({ id: exerciseId, dayId: day.id, name: exerciseName, logCount: logs[0]?.cnt ?? 0 })
  }, [day.id])

  const athletic = sourceTemplateId === ATHLETIC_ID
  const unresolvedLayout = athletic && athleticWarmups === null
  const useAthleticWarmups = athletic && !unresolvedLayout && athleticWarmups !== 3
  const notesDisabled = !workoutLogId || notesLoading || !!notesError
  const [choices, setChoices] = useState<Record<string, Record<string, string>>>({})
  const session = workoutLogId ?? ''
  const choiceKey = `forge:choices:${session}`
  const sessionChoices = useMemo<Record<string, string>>(() => {
    if (!athletic || !session) return {}
    if (choices[session]) return choices[session]
    try {
      return JSON.parse(localStorage.getItem(choiceKey) ?? '{}') ?? {}
    } catch {
      return {}
    }
  }, [athletic, session, choices, choiceKey])
  const slots = useMemo(() => athletic
    ? athleticSlots(day.exercises, blockNum, currentWeek, sessionChoices, setLogs)
    : day.exercises.map(exercise => ({
      id: exercise.id, options: [exercise], locked: false, canSkip: false, skipped: false, exercise,
    })), [athletic, day.exercises, blockNum, currentWeek, sessionChoices, setLogs])
  function choose(slot: string, id: string) {
    const next = { ...sessionChoices, [slot]: id }
    setChoices(prev => ({ ...prev, [session]: next }))
    try { localStorage.setItem(choiceKey, JSON.stringify(next)) } catch { /* In-memory only. */ }
  }

  const exerciseSetsInfo = useMemo(
    () =>
      slots.filter(slot => !slot.skipped).map(({ exercise: ex }) => ({
        id: ex.id,
        totalSets: getExerciseTotalSets(ex, currentWeek, getEffectiveMax(ex.id), useAthleticWarmups),
      })),
    [slots, currentWeek, getEffectiveMax, useAthleticWarmups],
  )
  const percentage = getCompletionPercentage(exerciseSetsInfo)

  const handleWeightChange = useCallback(
    (exerciseId: string, setIndex: number, value: string) => {
      upsertSetLog(exerciseId, setIndex, 'weight', value)
    },
    [upsertSetLog],
  )

  const handleRepsChange = useCallback(
    (exerciseId: string, setIndex: number, value: string) => {
      upsertSetLog(exerciseId, setIndex, 'reps', value)
    },
    [upsertSetLog],
  )

  // Completing an aux set at a new weight makes that weight the exercise's
  // default, so next week/block prefills with what was actually lifted
  const handleToggleComplete = useCallback(
    (exerciseId: string, setIndex: number, prefillWeight?: number, prefillReps?: number) => {
      if (actionRef.current) return
      const exercise = day.exercises.find((e) => e.id === exerciseId)
      const log = getSetLog(exerciseId, setIndex)
      const updated = toggleComplete(exerciseId, setIndex, prefillWeight, prefillReps)
      const newDefault = exercise && adoptedDefaultWeight(exercise, log, prefillWeight)
      const saveDefault = newDefault == null ? undefined : onSetDefaultWeight(exerciseId, newDefault)
      // Only an explicit completion can advance. Reopening a completed day,
      // switching alternatives, or loading history must not move the week.
      if (settings.autoAdvanceWeek && !log?.isCompleted && currentWeek < 3 && currentDay === days.length - 1
        && getCompletionPercentage(exerciseSetsInfo, updated) === 100) {
        void performAction(async () => {
          await Promise.all([flush(), saveDefault])
          if (mounted.current) await onAdvanceWeek()
        }, false)
      } else {
        void saveDefault?.catch((cause: unknown) => {
          setActionError(cause instanceof Error ? cause.message : String(cause))
        })
      }
    },
    [day.exercises, getSetLog, toggleComplete, onSetDefaultWeight, settings.autoAdvanceWeek,
      currentWeek, currentDay, days.length, exerciseSetsInfo, getCompletionPercentage, performAction, flush, onAdvanceWeek],
  )

  const loadPreviousNotesForModal = useCallback(async () => {
    if (!noteModal) return []
    if (noteModal.type === 'workout') {
      return getPreviousWorkoutNotes(day.id)
    } else if (noteModal.exerciseId) {
      return getPreviousNotes(noteModal.exerciseId)
    }
    return []
  }, [noteModal, day.id, getPreviousNotes, getPreviousWorkoutNotes])

  function card(ex: ExerciseWithWave, round?: number) {
    return (
      <ExerciseCard
        key={`${session}:${ex.id}`}
        exercise={ex}
        athletic={athletic}
        useAthleticWarmups={useAthleticWarmups}
        notesDisabled={notesDisabled}
        round={round}
        plus={athletic && blockNum > 1 && currentWeek < 3}
        weekIndex={currentWeek}
        currentMax={getEffectiveMax(ex.id)}
        getSetLog={getSetLog}
        barWeight={settings.barWeight}
        availablePlates={settings.availablePlates}
        onWeightChange={handleWeightChange}
        onRepsChange={handleRepsChange}
        onToggleComplete={handleToggleComplete}
        onClearSet={clearSet}
        onDelete={() => runAction(() => confirmArchiveExercise(ex.id, ex.name))}
        exerciseNote={exerciseNotes[ex.id]}
        onNoteClick={() => setNoteModal({ type: 'exercise', exerciseId: ex.id, exerciseName: ex.name })}
      />
    )
  }
  const pair = athletic ? slots.filter(({ exercise: ex }) =>
    ex.category === 'ss' && ['lateral_raise', 'db_curl'].includes(ex.exerciseKey)) : []

  return (
    <>
      {/* Sticky header */}
      <div className="px-4 pt-1 pb-3 border-b border-border sticky top-0 bg-bg z-[100]">
        <div className="flex justify-between items-center mb-2">
          <div>
            <span className="text-accent font-bold text-[19px] tracking-wider">FORGE</span>
          </div>
          <div className="flex gap-2 items-center">
            <span className="text-dim text-[17px]">
              Block {blockNum} · Wk {currentWeek + 1}
            </span>
            <button
              disabled={busy}
              aria-label="Settings"
              onClick={onOpenSettings}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center border rounded-md px-2 py-1 text-[17px] bg-transparent border-border-elevated text-muted hover:border-accent active:border-accent"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
          </div>
        </div>
        <DayTabs days={days} currentDay={currentDay} onSelectDay={(index) => void runAction(() => onSelectDay(index))} />
        <ProgressBar percentage={percentage} />
      </div>

      {/* Workout controls (week selector, training maxes, advance) */}
      <WorkoutControls
        programId={programId}
        blockNum={blockNum}
        currentWeek={currentWeek}
        cycle={cycle}
        waveExercises={labelledMaxes}
        getEffectiveMax={getEffectiveMax}
        onWeekChange={onWeekChange}
        onAdvance={requestAdvance}
        onReload={onReload}
        busy={busy || blocked}
        runAction={runAction}
      />

      {(loading || maxesLoading || saving) && <div role="status" className="px-4 py-2 text-muted">{maxesLoading ? 'Loading training maxima…' : loading ? 'Loading workout…' : 'Saving…'}</div>}
      {(error || maxesError || actionError) && (
        <div role="alert" className="px-4 py-2 text-danger">
          <p>{error || maxesError || actionError}</p>
          <button className="min-h-[44px] text-accent" disabled={busy} onClick={() => void retryLoading()}>Retry saving / loading</button>
        </div>
      )}

      {notesError && (
        <div role="alert" className="px-4 text-danger">
          {notesError}
          <button className="ml-2 min-h-[44px] text-accent active:text-bright" onClick={() => void reloadNotes()}>Retry notes</button>
        </div>
      )}
      {unresolvedLayout && !loading && (
        <div className="mx-3 mt-3 rounded-lg bg-card p-3 text-base">
          <p>This older session could use either layout. The preview shows three warmups. Choose the number you used to edit it. Saved weights and reps stay in order.</p>
          <div className="mt-2 flex gap-2">
            {([3, 2] as const).map(count => (
              <button key={count} className="min-h-[44px] flex-1 rounded border border-accent text-accent active:text-bright"
                disabled={blocked || busy} onClick={() => void runAction(() => confirmWarmups(count))}>
                {count} warmups
              </button>
            ))}
          </div>
        </div>
      )}
      <fieldset disabled={blocked || busy || unresolvedLayout} className="m-0 min-w-0 border-0 p-0">
      {athletic && workoutLogId && <WorkoutTimer key={workoutLogId} id={workoutLogId} />}

      {/* Day header */}
      <div className="px-4 pt-4 pb-2">
        <div className="flex justify-between items-start">
          <div>
            <div className="text-lg font-bold text-bright break-words">{day.subtitle || day.name}</div>
            <div className="text-[17px] text-dim mt-0.5">
              {day.focus} · {percentage}% complete
            </div>
          </div>
          <button
            disabled={notesDisabled}
            onClick={() => setNoteModal({ type: 'workout' })}
            className={`border min-h-[44px] rounded-lg px-2.5 py-1.5 cursor-pointer flex items-center gap-1 shrink-0 ${
              workoutNote
                ? 'bg-accent/[0.125] border-accent'
                : 'bg-transparent border-border-elevated'
            }`}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            <span className={`text-[16px] ${workoutNote ? 'text-accent' : 'text-dim'}`}>
              {workoutNote ? 'Notes' : 'Add note'}
            </span>
          </button>
        </div>
        {workoutNote && (
          <div className="mt-2 p-2 bg-accent/[0.06] rounded-md border-l-[3px] border-accent text-[17px] text-accent leading-relaxed">
            {workoutNote}
          </div>
        )}
      </div>

      {/* Exercise list */}
      <div className="px-3">
        {!loading && !maxesLoading && !maxesError && slots.map(slot => {
          const { exercise: ex, options, canSkip, locked, skipped } = slot
          if (pair.length === 2 && pair.includes(slot)) {
            if (slot !== pair[0]) return null
            const rounds = Math.max(...pair.map(s => s.exercise.sets))
            return <div key={ex.id}>
              {Array.from({ length: rounds }, (_, i) => {
                const active = pair.filter(s => i < s.exercise.sets)
                return <div key={i}>
                  <div className="py-2 text-muted">{active.length === 2 ? 'Superset' : 'Finish'} · Round {i + 1}/{rounds}</div>
                  {active.map(s => card(s.exercise, i))}
                </div>
              })}
            </div>
          }
          if (options.length === 1 && !canSkip) return card(ex)
          return <div key={ex.id}>
            <div className="flex gap-1 mb-1">
              {options.map(option => (
                <button key={option.id} disabled={locked} aria-pressed={!skipped && option.id === ex.id}
                  className="flex-1 min-h-[44px] rounded border border-border text-muted aria-pressed:text-accent aria-pressed:border-accent active:border-accent"
                  onClick={() => choose(slot.id, option.id)}>{option.name}</button>
              ))}
              {canSkip && <button disabled={locked} aria-pressed={skipped} onClick={() => choose(slot.id, 'skip')}
                className="min-h-[44px] min-w-[44px] px-2 text-muted aria-pressed:text-accent active:text-accent">Skip</button>}
            </div>
            {locked && <div className="text-sm text-muted mb-1">Clear logged sets to change this choice.</div>}
            {!skipped && card(ex)}
          </div>
        })}
      </div>

      {/* Progression footer */}
      <div className="px-4 pt-4 pb-6">
        {currentDay < days.length - 1 ? (
          <button
            disabled={busy || blocked}
            onClick={() => void runAction(() => onSelectDay(currentDay + 1))}
            className="w-full py-3 border border-border rounded-lg bg-card text-bright text-[17px] font-semibold cursor-pointer hover:border-accent active:border-accent transition-colors"
          >
            Next Day →
          </button>
        ) : currentWeek < 3 ? (
          <button
            disabled={busy || blocked}
            onClick={requestAdvance}
            className="w-full py-3 border-none rounded-lg bg-success text-white text-[17px] font-semibold cursor-pointer"
          >
            Advance to Week {currentWeek + 2} →
          </button>
        ) : (
          <button
            disabled={busy || blocked}
            onClick={requestAdvance}
            className="w-full py-3 border-none rounded-lg bg-accent text-bg text-[17px] font-semibold cursor-pointer"
          >
            Start New Block →
          </button>
        )}
      </div>

      </fieldset>

      {/* Note modal */}
      <AnimatePresence>
      {noteModal && (
        <NoteModal
          type={noteModal.type}
          title={noteModal.type === 'workout' ? 'Workout Notes' : 'Exercise Notes'}
          subtitle={
            noteModal.type === 'workout'
              ? `Block ${blockNum} · Week ${currentWeek + 1} · ${day.subtitle}`
              : noteModal.exerciseName ?? ''
          }
          currentNote={
            noteModal.type === 'workout'
              ? workoutNote
              : (noteModal.exerciseId ? exerciseNotes[noteModal.exerciseId] ?? '' : '')
          }
          onSave={(note) => noteModal.type === 'workout'
            ? saveWorkoutNote(note)
            : saveExerciseNote(noteModal.exerciseId!, note)}
          onClose={() => setNoteModal(null)}
          loadPreviousNotes={loadPreviousNotesForModal}
        />
      )}
      </AnimatePresence>

      {pendingArchive && (
        <ConfirmModal
          title="Remove Exercise"
          message={`Remove "${pendingArchive.name}" from this day?`}
          detail={
            pendingArchive.logCount > 0
              ? `Your ${pendingArchive.logCount} logged set(s) are kept. Restore it anytime from the Programs tab.`
              : 'You can restore it anytime from the Programs tab.'
          }
          confirmLabel="Remove"
          danger
          onConfirm={() => {
            setPendingArchive(null)
            void runAction(() => onArchiveExercise(pendingArchive.id, pendingArchive.dayId))
          }}
          onCancel={() => setPendingArchive(null)}
        />
      )}

      {showBlockConfirm && (
        <ConfirmModal
          title="Start New Block?"
          message={athletic ? 'Start the next block with your current training maxes?' : 'Start the next block using the training max strategy selected in Settings?'}
          detail={athletic ? 'Edit individual maxes in the new block when ready.' : 'TM increases are capped at 20% per block for safety.'}
          confirmLabel="Start New Block"
          loading={busy}
          onConfirm={() => {
            setShowBlockConfirm(false)
            void runAction(async () => {
              await onAdvanceBlock()
              void hapticMedium()
            })
          }}
          onCancel={() => setShowBlockConfirm(false)}
        />
      )}
    </>
  )
}
