import { useState, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { AnimatePresence, Reorder, useDragControls } from 'framer-motion'
import type { GeneratedProgram } from '../../lib/program-generator'
import { CATEGORY_CONFIG } from '../../lib/constants'
import { useWeightUnit } from '../../lib/units'
import { ExerciseEditor, type ExerciseFormData } from '../programs/ExerciseEditor'
import type { ExerciseCategory } from '../../types/program'
import { exerciseToFormData, formDataToExercise, exerciseSummary, tagExercises, type TaggedExercise } from './review-step-utils'
import { dayTabLabel, validateDayLabels } from '../../lib/day-labels'

function ReorderItem({ entry, onDragStart, onDragEnd, children }: {
  entry: TaggedExercise
  onDragStart: () => void
  onDragEnd: () => void
  children: (dragHandleProps: {
    onPointerDown: (event: ReactPointerEvent) => void
    onKeyDown: (event: ReactKeyboardEvent) => void
  }) => ReactNode
}) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      value={entry}
      dragListener={false}
      dragControls={controls}
      className="bg-card border border-border-elevated rounded-lg p-3 flex items-center gap-3 hover:border-accent transition-colors"
      whileDrag={{ scale: 1.02, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', zIndex: 50 }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      {children({
        onPointerDown: (event) => controls.start(event),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            controls.start(event as unknown as ReactPointerEvent)
          }
        },
      })}
    </Reorder.Item>
  )
}

interface ReviewStepProps {
  program: GeneratedProgram
  onUpdate: (program: GeneratedProgram) => void
  onConfirm: () => void
}

export function ReviewStep({ program, onUpdate, onConfirm }: ReviewStepProps) {
  const unit = useWeightUnit()
  const [activeDayIndex, setActiveDayIndex] = useState(0)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(null)
  const [editingDayInfo, setEditingDayInfo] = useState(false)
  const [dayEditValues, setDayEditValues] = useState({ name: '', subtitle: '', focus: '' })
  const [dayError, setDayError] = useState<string | null>(null)
  const isDragging = useRef(false)

  const activeDay = program.days[activeDayIndex]

  // Maintain stable UIDs per day as a ref map: dayIndex → TaggedExercise[]
  const uidMapRef = useRef<Map<number, TaggedExercise[]>>(new Map())

  const activeTagged = tagExercises(activeDay.exercises, uidMapRef.current.get(activeDayIndex))
  uidMapRef.current.set(activeDayIndex, activeTagged)

  function handleReorder(reordered: TaggedExercise[]) {
    isDragging.current = true
    setPendingDeleteIndex(null)
    // Update UID map with new order
    uidMapRef.current.set(activeDayIndex, reordered)
    const newDays = program.days.map((day, di) => {
      if (di !== activeDayIndex) return day
      return {
        ...day,
        exercises: reordered.map(({ exercise }) => exercise),
      }
    })
    onUpdate({ ...program, days: newDays })
    // Reset drag flag after a tick so click handler can check it
    requestAnimationFrame(() => { isDragging.current = false })
  }

  function handleCardClick(ei: number) {
    if (isDragging.current) return
    setEditingIndex(ei)
  }

  function handleDeleteExercise(exIndex: number) {
    uidMapRef.current.set(activeDayIndex, activeTagged.filter((_, index) => index !== exIndex))
    const newDays = program.days.map((day, di) => {
      if (di !== activeDayIndex) return day
      return {
        ...day,
        exercises: day.exercises.filter((_, ei) => ei !== exIndex),
      }
    })
    onUpdate({ ...program, days: newDays })
    setPendingDeleteIndex(null)
  }

  function handleEditSave(formData: ExerciseFormData) {
    if (editingIndex === null) return
    const updated = formDataToExercise(formData, activeDay.exercises[editingIndex].key)
    uidMapRef.current.set(activeDayIndex, activeTagged.map((entry, index) =>
      index === editingIndex ? { ...entry, exercise: updated } : entry,
    ))
    const newDays = program.days.map((day, di) => {
      if (di !== activeDayIndex) return day
      return {
        ...day,
        exercises: day.exercises.map((ex, ei) =>
          ei === editingIndex ? updated : ex,
        ),
      }
    })
    onUpdate({ ...program, days: newDays })
    setEditingIndex(null)
  }

  function handleAddSave(formData: ExerciseFormData) {
    const newEx = formDataToExercise(formData)
    const newDays = program.days.map((day, di) => {
      if (di !== activeDayIndex) return day
      return {
        ...day,
        exercises: [...day.exercises, newEx],
      }
    })
    onUpdate({ ...program, days: newDays })
    setIsAdding(false)
  }

  function startEditDayInfo() {
    setDayEditValues({
      name: activeDay.name,
      subtitle: activeDay.subtitle || '',
      focus: activeDay.focus || '',
    })
    setDayError(null)
    setEditingDayInfo(true)
  }

  function handleSaveDayInfo() {
    const name = dayEditValues.name.trim().slice(0, 100)
    const subtitle = dayEditValues.subtitle.trim().slice(0, 100)
    const validation = validateDayLabels(name, subtitle)
    if (validation) {
      setDayError(validation)
      return
    }
    setDayError(null)
    const newDays = program.days.map((day, di) => {
      if (di !== activeDayIndex) return day
      return {
        ...day,
        name,
        subtitle,
        focus: dayEditValues.focus.trim().slice(0, 200),
      }
    })
    onUpdate({ ...program, days: newDays })
    setEditingDayInfo(false)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-[18px] font-bold text-bright">
        Review your program
      </div>

      {/* Day tabs - horizontal scroll */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {program.days.map((day, i) => (
          <button
            key={i}
            onClick={() => { setActiveDayIndex(i); setPendingDeleteIndex(null); setEditingDayInfo(false) }}
            className={`flex-shrink-0 px-3 py-2 rounded-lg text-[15px] font-medium cursor-pointer transition-colors border whitespace-nowrap min-h-[44px] ${
              i === activeDayIndex
                ? 'bg-accent text-bg border-accent'
                : 'bg-card text-muted border-border-elevated hover:border-accent active:border-accent'
            }`}
          >
            {dayTabLabel(day, i)}
          </button>
        ))}
      </div>

      {/* Day name + focus — tappable to edit */}
      {editingDayInfo ? (
        <div className="flex flex-col gap-2 bg-card border border-border-elevated rounded-lg p-3">
          <input
            type="text"
            value={dayEditValues.name}
            onChange={(e) => setDayEditValues((v) => ({ ...v, name: e.target.value }))}
            placeholder="Day name"
            className="bg-bg border border-border-elevated rounded text-bright p-1.5 text-[16px] min-h-[44px] w-full outline-none focus:border-border-focus"
          />
          <input
            type="text"
            value={dayEditValues.subtitle}
            onChange={(e) => setDayEditValues((v) => ({ ...v, subtitle: e.target.value }))}
            placeholder="Tab label"
            className="bg-bg border border-border-elevated rounded text-bright p-1.5 text-[16px] min-h-[44px] w-full outline-none focus:border-border-focus"
          />
          <input
            type="text"
            value={dayEditValues.focus}
            onChange={(e) => setDayEditValues((v) => ({ ...v, focus: e.target.value }))}
            placeholder="Focus area"
            className="bg-bg border border-border-elevated rounded text-bright p-1.5 text-[16px] min-h-[44px] w-full outline-none focus:border-border-focus"
          />
          {dayError && <div role="alert" className="text-danger text-[14px]">{dayError}</div>}
          <div className="flex gap-2">
            <button
              onClick={handleSaveDayInfo}
              className="bg-success text-white font-semibold text-[15px] px-4 py-1.5 rounded border-none cursor-pointer min-h-[44px]"
            >
              Save
            </button>
            <button
              onClick={() => setEditingDayInfo(false)}
              className="text-muted border border-border rounded bg-transparent font-medium text-[15px] px-4 py-1.5 cursor-pointer min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div
          onClick={startEditDayInfo}
          className="flex items-center gap-2 cursor-pointer group"
        >
          <div>
            <div className="text-[16px] font-semibold text-bright">{dayTabLabel(activeDay, activeDayIndex)}</div>
            {activeDay.name !== dayTabLabel(activeDay, activeDayIndex) && (
              <div className="text-[13px] text-faint">{activeDay.name}</div>
            )}
            {activeDay.focus && <div className="text-[14px] text-dim">{activeDay.focus}</div>}
          </div>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-faint group-hover:text-accent group-active:text-accent transition-colors flex-shrink-0"
          >
            <path d="M17 3a2.83 2.83 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
          </svg>
        </div>
      )}

      <div className="text-[13px] text-faint">Drag to reorder</div>

      {/* Exercise cards — drag to reorder */}
      <Reorder.Group
        axis="y"
        values={activeTagged}
        onReorder={handleReorder}
        className="flex flex-col gap-2 list-none p-0 m-0"
      >
        {activeTagged.map((entry, ei) => {
          const ex = entry.exercise
          const catConfig = CATEGORY_CONFIG[ex.category as ExerciseCategory]
          return (
            <ReorderItem
              key={entry.uid}
              entry={entry}
              onDragStart={() => { isDragging.current = true }}
              onDragEnd={() => { setTimeout(() => { isDragging.current = false }, 100) }}
            >
              {(dragHandleProps) => (
                <>
              {/* Drag handle: only this surface starts a reorder, leaving the
                  rest of the card free for native vertical scrolling. */}
              <div
                data-drag-handle
                {...dragHandleProps}
                aria-label={`Reorder ${ex.name}`}
                role="button"
                tabIndex={0}
                style={{ touchAction: 'none' }}
                className="shrink-0 text-faint min-w-[44px] min-h-[44px] -my-2 flex items-center justify-center cursor-grab active:cursor-grabbing"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="9" cy="6" r="1.5" />
                  <circle cx="15" cy="6" r="1.5" />
                  <circle cx="9" cy="12" r="1.5" />
                  <circle cx="15" cy="12" r="1.5" />
                  <circle cx="9" cy="18" r="1.5" />
                  <circle cx="15" cy="18" r="1.5" />
                </svg>
              </div>
              <div className="flex-1 min-w-0" onClick={() => handleCardClick(ei)}>
                <div className="flex items-center gap-2">
                  <span className="text-[16px] font-semibold text-bright truncate">
                    {ex.name}
                  </span>
                  {catConfig && (
                    <span
                      className="text-[11px] font-bold px-1.5 py-0.5 rounded flex-shrink-0"
                      style={{
                        color: catConfig.badge,
                        border: `1px solid ${catConfig.badge}`,
                      }}
                    >
                      {catConfig.label}
                    </span>
                  )}
                </div>
                <div className="text-[14px] text-muted mt-0.5">
                  {exerciseSummary(ex, unit)}
                </div>
              </div>
              {/* Delete button */}
              {pendingDeleteIndex === ei ? (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleDeleteExercise(ei)}
                    className="bg-danger border-none rounded text-white px-2 py-1 text-[14px] font-semibold cursor-pointer min-h-[44px]"
                  >
                    Delete
                  </button>
                  <button
                    onClick={() => setPendingDeleteIndex(null)}
                    className="bg-border border-none rounded text-muted px-2 py-1 text-[14px] cursor-pointer min-h-[44px]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  aria-label={`Delete ${ex.name}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    setPendingDeleteIndex(ei)
                  }}
                  className="bg-transparent border-none text-dim hover:text-danger active:text-danger cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors"
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                    <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>
              )}
                </>
              )}
            </ReorderItem>
          )
        })}
      </Reorder.Group>

      {/* Add exercise button */}
      <button
        onClick={() => setIsAdding(true)}
        className="bg-card border border-dashed border-border-elevated rounded-lg p-3 min-h-[48px] flex items-center justify-center gap-2 cursor-pointer text-muted hover:border-accent hover:text-accent active:border-accent active:text-accent transition-colors"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
        <span className="text-[15px] font-medium">Add Exercise</span>
      </button>

      {/* Continue button */}
      <button
        onClick={onConfirm}
        className="mt-2 w-full bg-accent text-bg font-bold text-[17px] py-3 rounded-lg border-none cursor-pointer min-h-[48px] hover:opacity-90 active:opacity-80 transition-opacity"
      >
        Continue
      </button>

      {/* Exercise editor modals */}
      <AnimatePresence>
        {editingIndex !== null && (
          <ExerciseEditor
            initial={exerciseToFormData(activeDay.exercises[editingIndex])}
            onSave={handleEditSave}
            onClose={() => setEditingIndex(null)}
          />
        )}
        {isAdding && (
          <ExerciseEditor
            onSave={handleAddSave}
            onClose={() => setIsAdding(false)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
