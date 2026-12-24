import { useState, useEffect, useCallback } from 'react'
import { AnimatePresence } from 'framer-motion'
import { v4 as uuid } from 'uuid'
import { getDb, withTransaction, withWriteLock } from '../../lib/db'
import { saveWaveConfig } from '../../lib/seed'
import { displayWeight, useWeightUnit } from '../../lib/units'
import { changeDayOrder, checkDayDeletion } from './program-days'
import { CATEGORY_CONFIG } from '../../lib/constants'
import { ExerciseEditor, type ExerciseFormData } from './ExerciseEditor'
import type { ExerciseCategory } from '../../types/program'
import { ConfirmModal } from '../ui/ConfirmModal'
import { dayTabLabel, validateDayLabels } from '../../lib/day-labels'
import { validateExerciseBounds } from '../../lib/exercise-limits'
import { exerciseSlug } from '../../lib/exercise-library'

interface ProgramBuilderProps {
  programId: string
  onBrowseTemplates: () => void
  onCreateNew: () => void
  onChanged: () => Promise<void>
}

interface DayRow {
  id: string
  day_index: number
  name: string
  subtitle: string
  focus: string
}

interface ExRow {
  id: string
  day_id: string
  exercise_index: number
  exercise_key: string
  name: string
  category: string
  sets: number
  reps: number
  default_weight: number
  note: string
  is_wave: number
  current_max: number | null
}

export function ProgramBuilder({ programId, onBrowseTemplates, onCreateNew, onChanged }: ProgramBuilderProps) {
  const unit = useWeightUnit()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [days, setDays] = useState<DayRow[]>([])
  const [exercises, setExercises] = useState<Map<string, ExRow[]>>(new Map())
  const [archivedExercises, setArchivedExercises] = useState<Map<string, ExRow[]>>(new Map())
  const [selectedDay, setSelectedDay] = useState(0)
  const [editingExercise, setEditingExercise] = useState<{ dayId: string; exercise?: ExRow } | null>(null)
  const [editingDay, setEditingDay] = useState<string | null>(null)
  const [dayEditValue, setDayEditValue] = useState({ name: '', subtitle: '', focus: '' })
  const [dayEditError, setDayEditError] = useState<string | null>(null)
  const [programName, setProgramName] = useState('')
  const [pendingDeleteDay, setPendingDeleteDay] = useState<DayRow | null>(null)
  const [pendingDeleteExercise, setPendingDeleteExercise] = useState<{ id: string; dayId: string; name: string; logCount: number } | null>(null)

  const loadProgram = useCallback(async () => {
    const db = await getDb()

    const pRows = await db.select<Array<{ name: string }>>(`SELECT name FROM programs WHERE id = ?`, [programId])
    if (!pRows.length) throw new Error('Program not found.')

    const dayRows = await db.select<DayRow[]>(
      `SELECT id, day_index, name, subtitle, focus FROM days WHERE program_id = ? ORDER BY day_index, rowid`,
      [programId],
    )
    const exMap = new Map<string, ExRow[]>()
    const archivedMap = new Map<string, ExRow[]>()
    const rows = await db.select<Array<ExRow & { archived_at: string | null }>>(
      `SELECT e.id, e.day_id, e.exercise_index, e.exercise_key, e.name, e.category, e.sets, e.reps,
         e.default_weight, e.note, e.is_wave, e.archived_at, COALESCE(
           (SELECT value FROM training_maxes WHERE exercise_id = e.id ORDER BY created_at DESC, rowid DESC LIMIT 1),
           wc.base_max
         ) AS current_max
       FROM exercises e JOIN days d ON d.id = e.day_id
       LEFT JOIN wave_configs wc ON wc.exercise_id = e.id
       WHERE d.program_id = ?
       ORDER BY CASE WHEN e.archived_at IS NOT NULL THEN e.name END, e.exercise_index, e.rowid`,
      [programId],
    )
    for (const ex of rows) {
      const map = ex.archived_at === null ? exMap : archivedMap
      const entries = map.get(ex.day_id)
      if (entries) entries.push(ex)
      else map.set(ex.day_id, [ex])
    }
    setProgramName(pRows[0].name)
    setDays(dayRows)
    setExercises(exMap)
    setArchivedExercises(archivedMap)
  }, [programId])

  const runAction = useCallback(async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void runAction(loadProgram)
  }, [loadProgram, runAction])

  const currentDay = days[selectedDay]
  const currentExercises = currentDay ? exercises.get(currentDay.id) ?? [] : []
  const currentArchived = currentDay ? archivedExercises.get(currentDay.id) ?? [] : []

  async function refreshAfterMutation() {
    await loadProgram()
    await onChanged()
  }

  async function handleAddDay() {
    const dayId = uuid()
    await withTransaction(async (db) => {
      const indices = await db.select<Array<{ next_index: number }>>(
        `SELECT COALESCE(MAX(day_index), -1) + 1 AS next_index FROM days WHERE program_id = ?`,
        [programId],
      )
      const newIndex = indices[0].next_index
      await db.execute(
        `INSERT INTO days (id, program_id, day_index, name, subtitle, focus) VALUES (?, ?, ?, ?, ?, ?)`,
        [dayId, programId, newIndex, `Day ${newIndex + 1}`, `Day ${newIndex + 1}`, ''],
      )
    })
    await refreshAfterMutation()
    setSelectedDay(days.length)
  }

  async function confirmDeleteDay(day: DayRow) {
    await checkDayDeletion(await getDb(), day.id)
    setPendingDeleteDay(day)
  }

  async function handleDayOrder(dayId: string, action: 'delete' | -1 | 1) {
    const index = await changeDayOrder(programId, dayId, action)
    setSelectedDay(index)
    await refreshAfterMutation()
  }

  async function handleSaveDayEdit(dayId: string) {
    const name = dayEditValue.name.trim().slice(0, 100)
    const subtitle = dayEditValue.subtitle.trim().slice(0, 100)
    const validation = validateDayLabels(name, subtitle)
    if (validation) {
      setDayEditError(validation)
      return
    }
    setDayEditError(null)
    await withWriteLock(async () => {
      const db = await getDb()
      await db.execute(`UPDATE days SET name = ?, subtitle = ?, focus = ? WHERE id = ?`, [
        name,
        subtitle,
        dayEditValue.focus.trim().slice(0, 200),
        dayId,
      ])
    })
    setEditingDay(null)
    await refreshAfterMutation()
  }

  async function handleSaveExercise(data: ExerciseFormData) {
    if (!editingExercise) return
    const bounds = validateExerciseBounds(data)
    if (bounds) throw new Error(bounds)
    await withTransaction(async (db) => {
      const exerciseId = editingExercise.exercise?.id ?? uuid()
      if (editingExercise.exercise) {
        await db.execute(
          `UPDATE exercises SET name = ?, category = ?, sets = ?, reps = ?, default_weight = ?, note = ?, is_wave = ? WHERE id = ?`,
          [data.name, data.category, data.sets, data.reps, data.defaultWeight, data.note, data.isWave ? 1 : 0, exerciseId],
        )
      } else {
        // Read the live maximum inside the transaction: active count can collide
        // with a sparse index, and archived indices are not part of this order.
        const indices = await db.select<Array<{ next_index: number }>>(
          `SELECT COALESCE(MAX(exercise_index), -1) + 1 AS next_index FROM exercises WHERE day_id = ? AND archived_at IS NULL`,
          [editingExercise.dayId],
        )
        const newIndex = indices[0].next_index
        const exerciseKey = exerciseSlug(data.name)
        await db.execute(
          `INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, reps, default_weight, note, is_wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [exerciseId, editingExercise.dayId, newIndex, exerciseKey, data.name, data.category, data.sets, data.reps, data.defaultWeight, data.note, data.isWave ? 1 : 0],
        )
      }
      if (data.isWave) await saveWaveConfig(db, exerciseId, data.baseMax, editingExercise.exercise?.current_max)
    })
    setEditingExercise(null)
    await runAction(refreshAfterMutation)
  }

  async function confirmDeleteExercise(exerciseId: string, dayId: string) {
    const db = await getDb()
    const ex = (exercises.get(dayId) ?? []).find((e) => e.id === exerciseId)
    const logs = await db.select<Array<{ cnt: number }>>(
      `SELECT COUNT(*) as cnt FROM set_logs WHERE exercise_id = ?`,
      [exerciseId],
    )
    setPendingDeleteExercise({ id: exerciseId, dayId, name: ex?.name || 'this exercise', logCount: logs[0]?.cnt ?? 0 })
  }

  async function handleArchiveExercise(exerciseId: string, dayId: string) {
    const remaining = (exercises.get(dayId) ?? []).filter((e) => e.id !== exerciseId)
    await withTransaction(async (db) => {
      await db.execute(`UPDATE exercises SET archived_at = datetime('now') WHERE id = ?`, [exerciseId])
      for (let i = 0; i < remaining.length; i++) {
        await db.execute(`UPDATE exercises SET exercise_index = ? WHERE id = ?`, [i, remaining[i].id])
      }
    })
    await refreshAfterMutation()
  }

  async function handleRestoreExercise(exerciseId: string, dayId: string) {
    await withTransaction(async (db) => {
      await db.execute(
        `UPDATE exercises SET archived_at = NULL, exercise_index = (
          SELECT COALESCE(MAX(exercise_index), -1) + 1 FROM exercises
          WHERE day_id = ? AND archived_at IS NULL
        ) WHERE id = ? AND day_id = ? AND archived_at IS NOT NULL`,
        [dayId, exerciseId, dayId],
      )
    })
    await refreshAfterMutation()
  }

  async function handleMoveExercise(exerciseId: string, dayId: string, direction: -1 | 1) {
    const dayExercises = exercises.get(dayId) ?? []
    const idx = dayExercises.findIndex((e) => e.id === exerciseId)
    if (idx < 0) return
    const newIdx = idx + direction
    if (newIdx < 0 || newIdx >= dayExercises.length) return

    const other = dayExercises[newIdx]
    await withTransaction(async (db) => {
      await db.execute(`UPDATE exercises SET exercise_index = ? WHERE id = ?`, [other.exercise_index, exerciseId])
      await db.execute(`UPDATE exercises SET exercise_index = ? WHERE id = ?`, [dayExercises[idx].exercise_index, other.id])
    })
    await refreshAfterMutation()
  }

  return (
    <fieldset disabled={busy} className="m-0 min-w-0 border-none px-4 py-4">
      {error && <div role="alert" className="sticky top-0 z-10 bg-card text-danger text-[16px] p-3 mb-3">{error}</div>}
      <div className="flex justify-between items-center mb-3">
        <div>
          <div className="text-[17px] font-semibold text-accent">PROGRAM EDITOR</div>
          <div className="text-[17px] text-muted mt-0.5">{programName}</div>
        </div>
        <button
          onClick={onBrowseTemplates}
          className="text-[17px] bg-transparent text-muted border border-border rounded-md px-3 py-2 min-h-[44px] cursor-pointer hover:text-bright active:text-bright"
        >
          Programs &amp; Templates
        </button>
      </div>

      <button
        onClick={onCreateNew}
        className="w-full py-3 mb-4 border border-accent rounded-lg bg-accent/[0.08] text-accent text-[17px] font-semibold cursor-pointer hover:bg-accent/[0.15] active:bg-accent/[0.15] transition-colors"
      >
        + Create New Program
      </button>

      {/* Day tabs */}
      <div className="flex gap-1 mb-3 overflow-x-auto pb-1 -mx-1 px-1">
        {days.map((day, i) => (
          <button
            key={day.id}
            onClick={() => { setSelectedDay(i); setError(null) }}
            className={`flex-shrink-0 min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded-md text-[17px] border-none cursor-pointer whitespace-nowrap ${
              i === selectedDay ? 'bg-accent text-bg font-bold' : 'bg-border text-muted'
            }`}
          >
            {dayTabLabel(day, i)}
          </button>
        ))}
        <button
          onClick={() => runAction(handleAddDay)}
          className="flex-shrink-0 min-h-[44px] px-2.5 py-1.5 rounded-md text-[17px] border border-dashed border-border bg-transparent text-faint cursor-pointer whitespace-nowrap hover:text-muted active:text-muted"
        >
          + Day
        </button>
      </div>

      {/* Day header */}
      {currentDay && (
        <div className="mb-3 p-3 bg-card border border-border-elevated rounded-lg shadow-card">
          {editingDay === currentDay.id ? (
            <div className="space-y-2">
              <input
                value={dayEditValue.name}
                onChange={(e) => setDayEditValue({ ...dayEditValue, name: e.target.value })}
                className="w-full bg-bg border border-border-elevated rounded text-bright p-1.5 text-[18px]"
                placeholder="Day name (e.g. Day 1)"
                autoFocus
              />
              <input
                value={dayEditValue.subtitle}
                onChange={(e) => setDayEditValue({ ...dayEditValue, subtitle: e.target.value })}
                className="w-full bg-bg border border-border-elevated rounded text-bright p-1.5 text-[18px]"
                placeholder="Tab label (e.g. Squat Day)"
              />
              <input
                value={dayEditValue.focus}
                onChange={(e) => setDayEditValue({ ...dayEditValue, focus: e.target.value })}
                className="w-full bg-bg border border-border-elevated rounded text-bright p-1.5 text-[18px]"
                placeholder="Focus area"
              />
              {dayEditError && <div role="alert" className="text-danger text-[16px]">{dayEditError}</div>}
              <div className="flex gap-1">
                <button onClick={() => runAction(() => handleSaveDayEdit(currentDay.id))} className="text-[16px] bg-success text-white border-none rounded px-3 py-2 min-h-[44px] cursor-pointer">Save</button>
                <button onClick={() => setEditingDay(null)} className="text-[16px] text-muted border border-border bg-transparent rounded px-3 py-2 min-h-[44px] cursor-pointer">Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex justify-between items-start">
              <div>
                <div className="text-[19px] font-bold text-bright">{dayTabLabel(currentDay, selectedDay)}</div>
                {currentDay.name !== dayTabLabel(currentDay, selectedDay) && (
                  <div className="text-[15px] text-faint mt-0.5">{currentDay.name}</div>
                )}
                {currentDay.focus && <div className="text-[16px] text-dim mt-0.5">{currentDay.focus}</div>}
              </div>
              <div className="flex gap-1">
                {days.length > 1 && (
                  <>
                    <button
                      onClick={() => runAction(() => handleDayOrder(currentDay.id, -1))}
                      disabled={selectedDay === 0}
                      aria-label="Move day earlier"
                      className="text-[16px] text-muted bg-transparent border border-border rounded px-3 py-2 min-w-[44px] min-h-[44px] cursor-pointer disabled:opacity-20 active:text-bright"
                    >
                      &#9664;
                    </button>
                    <button
                      onClick={() => runAction(() => handleDayOrder(currentDay.id, 1))}
                      disabled={selectedDay === days.length - 1}
                      aria-label="Move day later"
                      className="text-[16px] text-muted bg-transparent border border-border rounded px-3 py-2 min-w-[44px] min-h-[44px] cursor-pointer disabled:opacity-20 active:text-bright"
                    >
                      &#9654;
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    setDayEditError(null)
                    setEditingDay(currentDay.id)
                    setDayEditValue({ name: currentDay.name, subtitle: currentDay.subtitle, focus: currentDay.focus })
                  }}
                  className="text-[16px] text-muted bg-transparent border border-border rounded px-3 py-2 min-h-[44px] cursor-pointer active:text-bright"
                >
                  Edit
                </button>
                {days.length > 1 && (
                  <button
                    onClick={() => runAction(() => confirmDeleteDay(currentDay))}
                    className="text-[16px] text-faint bg-transparent border border-border rounded px-3 py-2 min-h-[44px] cursor-pointer hover:text-danger active:text-danger"
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Exercise list */}
      {currentDay && (
        <div className="space-y-1.5">
          {currentExercises.map((ex, idx) => {
            const cat = CATEGORY_CONFIG[ex.category as keyof typeof CATEGORY_CONFIG] ?? CATEGORY_CONFIG.acc
            return (
              <div key={ex.id} className="flex items-center gap-2 p-2.5 bg-card border border-border-elevated rounded-lg shadow-card">
                {/* Reorder buttons */}
                <div className="flex flex-col gap-0.5">
                  <button
                    onClick={() => runAction(() => handleMoveExercise(ex.id, currentDay.id, -1))}
                    aria-label={`Move ${ex.name} earlier`}
                    disabled={idx === 0}
                    className="text-[16px] text-faint bg-transparent border-none cursor-pointer disabled:opacity-20 min-w-[44px] min-h-[44px] flex items-center justify-center leading-none"
                  >
                    &#9650;
                  </button>
                  <button
                    onClick={() => runAction(() => handleMoveExercise(ex.id, currentDay.id, 1))}
                    aria-label={`Move ${ex.name} later`}
                    disabled={idx === currentExercises.length - 1}
                    className="text-[16px] text-faint bg-transparent border-none cursor-pointer disabled:opacity-20 min-w-[44px] min-h-[44px] flex items-center justify-center leading-none"
                  >
                    &#9660;
                  </button>
                </div>

                {/* Exercise info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[18px] font-semibold text-bright truncate">{ex.name}</span>
                    <span
                      className="text-[8px] font-bold tracking-wider rounded-[3px] px-1 py-0.5 shrink-0"
                      style={{ color: cat.badge, background: `${cat.badge}18` }}
                    >
                      {cat.label}
                    </span>
                  </div>
                  <div className="text-[16px] text-faint">
                    {ex.is_wave
                      ? ex.current_max && ex.current_max > 0
                        ? `Wave · TM: ${displayWeight(ex.current_max, unit)} ${unit}`
                        : 'Wave · Set a training max'
                      : `${ex.sets}×${ex.reps}${ex.default_weight ? ` @ ${displayWeight(ex.default_weight, unit)} ${unit}` : ''}`}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-1 shrink-0">
                  <button
                    onClick={() => setEditingExercise({ dayId: currentDay.id, exercise: ex })}
                    aria-label={`Edit ${ex.name}`}
                    className="text-[16px] text-muted bg-transparent border border-border rounded px-2.5 py-1.5 min-h-[44px] cursor-pointer active:text-bright"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => runAction(() => confirmDeleteExercise(ex.id, currentDay.id))}
                    aria-label={`Remove ${ex.name}`}
                    className="text-[16px] text-faint bg-transparent border border-border rounded px-2.5 py-1.5 min-w-[44px] min-h-[44px] cursor-pointer hover:text-danger active:text-danger"
                  >
                    x
                  </button>
                </div>
              </div>
            )
          })}

          {/* Add exercise button */}
          {currentDay && (
            <button
              onClick={() => setEditingExercise({ dayId: currentDay.id })}
              className="w-full py-2.5 border border-dashed border-border rounded-lg bg-transparent text-faint text-[17px] cursor-pointer hover:text-muted hover:border-muted"
            >
              + Add Exercise
            </button>
          )}

          {/* Archived exercises */}
          {currentArchived.length > 0 && (
            <div className="pt-3">
              <div className="text-[14px] text-dim font-semibold tracking-wider mb-1.5">ARCHIVED</div>
              {currentArchived.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between gap-2 p-2.5 mb-1.5 bg-card/50 border border-border rounded-lg">
                  <span className="text-[17px] text-muted truncate">{ex.name}</span>
                  <button
                    onClick={() => runAction(() => handleRestoreExercise(ex.id, currentDay.id))}
                    className="text-[16px] text-accent bg-transparent border border-border rounded px-3 py-1.5 min-h-[44px] cursor-pointer shrink-0 hover:border-accent active:border-accent"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confirm delete day */}
      <AnimatePresence>
      {pendingDeleteDay && (
        <ConfirmModal
          title="Delete Day?"
          message={`Delete "${pendingDeleteDay.subtitle || pendingDeleteDay.name}" and all its exercises?`}
          detail="Empty workout previews for this day will also be removed. This cannot be undone."
          confirmLabel="Delete Day"
          danger
          onConfirm={() => {
            setPendingDeleteDay(null)
            void runAction(() => handleDayOrder(pendingDeleteDay.id, 'delete'))
          }}
          onCancel={() => setPendingDeleteDay(null)}
        />
      )}
      </AnimatePresence>

      {/* Confirm archive exercise */}
      <AnimatePresence>
      {pendingDeleteExercise && (
        <ConfirmModal
          title="Remove Exercise?"
          message={`Remove "${pendingDeleteExercise.name}" from this day?`}
          detail={
            pendingDeleteExercise.logCount > 0
              ? `Your ${pendingDeleteExercise.logCount} logged set(s) are kept. Restore it anytime from the Archived section.`
              : 'You can restore it anytime from the Archived section.'
          }
          confirmLabel="Remove"
          danger
          onConfirm={() => {
            setPendingDeleteExercise(null)
            void runAction(() => handleArchiveExercise(pendingDeleteExercise.id, pendingDeleteExercise.dayId))
          }}
          onCancel={() => setPendingDeleteExercise(null)}
        />
      )}
      </AnimatePresence>

      {/* Exercise editor modal */}
      <AnimatePresence>
      {editingExercise && (
        <ExerciseEditor
          initial={
            editingExercise.exercise
              ? {
                  name: editingExercise.exercise.name,
                  category: editingExercise.exercise.category as ExerciseCategory,
                  sets: editingExercise.exercise.sets,
                  reps: editingExercise.exercise.reps,
                  defaultWeight: editingExercise.exercise.default_weight,
                  note: editingExercise.exercise.note,
                  isWave: !!editingExercise.exercise.is_wave,
                  baseMax: editingExercise.exercise.current_max ?? 0,
                }
              : undefined
          }
          onSave={handleSaveExercise}
          onClose={() => setEditingExercise(null)}
        />
      )}
      </AnimatePresence>
    </fieldset>
  )
}
