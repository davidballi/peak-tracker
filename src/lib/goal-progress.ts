import type Database from '@tauri-apps/plugin-sql'
import { estimatedOneRepMax } from './calc'
import type { GoalType } from '../types/goal'

export interface GoalSetRow {
  weight: number | null
  reps: number | null
}

export interface GoalSetEvidence extends GoalSetRow {
  loggedAt: string
}

export interface GoalSetLogRow extends GoalSetRow {
  exercise_id: string
  logged_at: string
  is_completed?: number | boolean | null
}

export interface GoalAchievementRow {
  id: string
  exercise_id: string
  // Export rows type this as string because the SQLite value crosses an IPC boundary.
  goal_type: GoalType | string
  target_value: number
  achieved_at: string | null
}

export interface GoalDerivedAchievement {
  currentValue: number
  firstQualifyingAt: string | null
  achievedAt: string | null
}

export interface ReconciledProgramGoal {
  id: string
  exerciseId: string
  exerciseName: string
  goalType: GoalType
  targetValue: number
  currentValue: number
  progress: number
  deadline: string | null
  achievedAt: string | null
  createdAt: string
}

export interface GoalAchievementChange {
  goalId: string
  exerciseId: string
  exerciseName: string
  previousAchievedAt: string | null
  achievedAt: string | null
}

export interface GoalReconciliationResult {
  goals: ReconciledProgramGoal[]
  changes: GoalAchievementChange[]
  newlyAchieved: GoalAchievementChange[]
}

interface GoalRow {
  id: string
  exercise_id: string
  exercise_name: string
  goal_type: GoalType
  target_value: number
  deadline: string | null
  achieved_at: string | null
  created_at: string
}

interface GoalSetQueryRow {
  exerciseId: string
  weight: number | null
  reps: number | null
  loggedAt: string
}

function goalSetValue(goalType: GoalType, set: GoalSetRow): number | null {
  if (goalType === 'e1rm') {
    if (set.weight === null || set.weight <= 0 || set.reps === null || set.reps <= 0) return null
    return estimatedOneRepMax(set.weight, set.reps)
  }
  if (goalType === 'weight') {
    return set.weight !== null && set.weight > 0 ? set.weight : null
  }
  return set.reps !== null && set.reps > 0 ? set.reps : null
}

function timestampMs(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  let normalized = trimmed
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    normalized = `${trimmed}T00:00:00Z`
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(trimmed)) {
    // SQLite datetime('now') is UTC and has no zone suffix.
    normalized = `${trimmed.replace(' ', 'T')}Z`
  }
  const parsed = Date.parse(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function computeGoalCurrentValue(goalType: GoalType, sets: GoalSetRow[]): number {
  let best = 0
  for (const set of sets) {
    const value = goalSetValue(goalType, set)
    if (value !== null) best = Math.max(best, value)
  }
  return best
}

export function firstQualifyingSetAt(
  goalType: GoalType,
  targetValue: number,
  sets: GoalSetEvidence[],
): string | null {
  let earliest: { ms: number; loggedAt: string } | null = null
  for (const set of sets) {
    const value = goalSetValue(goalType, set)
    if (value === null || value < targetValue) continue
    const ms = timestampMs(set.loggedAt)
    if (ms === null) continue
    if (!earliest || ms < earliest.ms || (ms === earliest.ms && set.loggedAt < earliest.loggedAt)) {
      earliest = { ms, loggedAt: set.loggedAt }
    }
  }
  return earliest?.loggedAt ?? null
}

/**
 * Derive the effective achievement state from completed-set evidence.
 * A prior achievement is preserved while it remains supported so imported
 * history keeps its original date. New achievements use the first qualifying
 * set's timestamp rather than the time the Goals screen happens to open.
 */
export function deriveGoalAchievement(
  goalType: GoalType,
  targetValue: number,
  existingAchievedAt: string | null,
  sets: GoalSetEvidence[],
): GoalDerivedAchievement {
  const currentValue = computeGoalCurrentValue(goalType, sets)
  const firstQualifyingAt = firstQualifyingSetAt(goalType, targetValue, sets)
  const supported = currentValue >= targetValue && firstQualifyingAt !== null
  return {
    currentValue,
    firstQualifyingAt,
    achievedAt: supported ? (existingAchievedAt || firstQualifyingAt) : null,
  }
}

/** Pure export reconciliation: derive goals from the rows already in a backup. */
export function deriveGoalAchievements<T extends GoalAchievementRow>(
  goals: readonly T[],
  sets: readonly GoalSetLogRow[],
): T[] {
  const setsByExercise = new Map<string, GoalSetEvidence[]>()
  for (const set of sets) {
    if (set.is_completed !== undefined && set.is_completed !== 1 && set.is_completed !== true) continue
    const evidence = { weight: set.weight, reps: set.reps, loggedAt: set.logged_at }
    const list = setsByExercise.get(set.exercise_id)
    if (list) list.push(evidence)
    else setsByExercise.set(set.exercise_id, [evidence])
  }

  return goals.map((goal) => {
    const goalType = goal.goal_type
    if (goalType !== 'e1rm' && goalType !== 'weight' && goalType !== 'reps') return { ...goal }
    const { achievedAt } = deriveGoalAchievement(
      goalType,
      goal.target_value,
      goal.achieved_at ?? null,
      setsByExercise.get(goal.exercise_id) ?? [],
    )
    return { ...goal, achieved_at: achievedAt }
  })
}

async function loadGoalState(db: Database, programId: string) {
  const rows = await db.select<GoalRow[]>(
    `SELECT sg.id, sg.exercise_id, e.name AS exercise_name, sg.goal_type, sg.target_value, sg.deadline, sg.achieved_at, sg.created_at
     FROM strength_goals sg
     JOIN exercises e ON sg.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ?
     ORDER BY sg.created_at DESC`,
    [programId],
  )

  const exerciseIds = [...new Set(rows.map((row) => row.exercise_id))]
  const setsByExercise = new Map<string, GoalSetEvidence[]>()
  if (exerciseIds.length > 0) {
    const placeholders = exerciseIds.map(() => '?').join(',')
    const setRows = await db.select<GoalSetQueryRow[]>(
      `SELECT sl.exercise_id AS exerciseId, sl.weight, sl.reps, sl.logged_at AS loggedAt
       FROM set_logs sl
       JOIN workout_logs wl ON sl.workout_log_id = wl.id
       WHERE wl.program_id = ? AND sl.is_completed = 1 AND sl.exercise_id IN (${placeholders})
       ORDER BY sl.logged_at, sl.rowid`,
      [programId, ...exerciseIds],
    )
    for (const row of setRows) {
      const evidence = { weight: row.weight, reps: row.reps, loggedAt: row.loggedAt }
      const list = setsByExercise.get(row.exerciseId)
      if (list) list.push(evidence)
      else setsByExercise.set(row.exerciseId, [evidence])
    }
  }

  const goals: ReconciledProgramGoal[] = []
  const changes: GoalAchievementChange[] = []
  for (const row of rows) {
    const derived = deriveGoalAchievement(
      row.goal_type,
      row.target_value,
      row.achieved_at,
      setsByExercise.get(row.exercise_id) ?? [],
    )
    const progress = row.target_value > 0
      ? Math.min(100, Math.round((derived.currentValue / row.target_value) * 100))
      : 0
    goals.push({
      id: row.id,
      exerciseId: row.exercise_id,
      exerciseName: row.exercise_name,
      goalType: row.goal_type,
      targetValue: row.target_value,
      currentValue: derived.currentValue,
      progress,
      deadline: row.deadline,
      achievedAt: derived.achievedAt,
      createdAt: row.created_at,
    })
    if (derived.achievedAt !== row.achieved_at) {
      changes.push({
        goalId: row.id,
        exerciseId: row.exercise_id,
        exerciseName: row.exercise_name,
        previousAchievedAt: row.achieved_at,
        achievedAt: derived.achievedAt,
      })
    }
  }
  return { goals, changes }
}

/** Read effective goal state without mutating the database. */
export async function readProgramGoals(db: Database, programId: string): Promise<ReconciledProgramGoal[]> {
  return (await loadGoalState(db, programId)).goals
}

/**
 * Reconcile achievements on the caller's transaction handle.
 * The caller owns serialization and atomicity; this helper never opens a
 * transaction or takes a write lock itself.
 */
export async function reconcileProgramGoals(
  db: Database,
  programId: string,
): Promise<GoalReconciliationResult> {
  const { goals, changes } = await loadGoalState(db, programId)
  for (const change of changes) {
    await db.execute(
      'UPDATE strength_goals SET achieved_at = ? WHERE id = ?',
      [change.achievedAt, change.goalId],
    )
  }
  return {
    goals,
    changes,
    newlyAchieved: changes.filter(
      (change) => change.previousAchievedAt === null && change.achievedAt !== null,
    ),
  }
}
