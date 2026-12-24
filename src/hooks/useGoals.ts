import { useState, useEffect, useCallback } from 'react'
import { v4 as uuid } from 'uuid'
import type Database from '@tauri-apps/plugin-sql'
import { getDb, withTransaction } from '../lib/db'
import { computeGoalCurrentValue, type GoalSetRow } from '../lib/goal-progress'
import { hapticMedium } from '../lib/haptics'
import type { GoalType } from '../types/goal'

export interface GoalWithProgress {
  id: string
  exerciseId: string
  exerciseName: string
  goalType: GoalType
  targetValue: number
  currentValue: number
  progress: number // 0-100
  deadline: string | null
  achievedAt: string | null
  createdAt: string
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

function completedGoalSets(db: Database, programId: string, exerciseIds: string[]) {
  const placeholders = exerciseIds.map(() => '?').join(',')
  return db.select<Array<GoalSetRow & { exerciseId: string }>>(
    `SELECT sl.exercise_id AS exerciseId, sl.weight, sl.reps
     FROM set_logs sl
     JOIN workout_logs wl ON sl.workout_log_id = wl.id
     WHERE wl.program_id = ? AND sl.is_completed = 1 AND sl.exercise_id IN (${placeholders})`,
    [programId, ...exerciseIds],
  )
}

export function useGoals(programId: string) {
  const [goals, setGoals] = useState<GoalWithProgress[]>([])
  const [loading, setLoading] = useState(true)

  const loadGoals = useCallback(async () => {
    const db = await getDb()

    const rows = await db.select<GoalRow[]>(
      `SELECT sg.id, sg.exercise_id, e.name AS exercise_name, sg.goal_type, sg.target_value, sg.deadline, sg.achieved_at, sg.created_at
       FROM strength_goals sg
       JOIN exercises e ON sg.exercise_id = e.id
       JOIN days d ON e.day_id = d.id
       WHERE d.program_id = ?
       ORDER BY sg.created_at DESC`,
      [programId],
    )

    // One set_logs fetch for all goal exercises instead of 3 queries per goal
    // (each db call is a Tauri IPC round-trip)
    const setsByExercise = new Map<string, GoalSetRow[]>()
    const exerciseIds = [...new Set(rows.map((r) => r.exercise_id))]
    if (exerciseIds.length > 0) {
      const setRows = await completedGoalSets(db, programId, exerciseIds)
      for (const row of setRows) {
        const list = setsByExercise.get(row.exerciseId)
        if (list) list.push(row)
        else setsByExercise.set(row.exerciseId, [row])
      }
    }

    const enriched: GoalWithProgress[] = rows.map((row) => {
      const goalType = row.goal_type
      const currentValue = computeGoalCurrentValue(goalType, setsByExercise.get(row.exercise_id) ?? [])
      const progress = row.target_value > 0 ? Math.min(100, Math.round((currentValue / row.target_value) * 100)) : 0

      return {
        id: row.id,
        exerciseId: row.exercise_id,
        exerciseName: row.exercise_name,
        goalType,
        targetValue: row.target_value,
        currentValue,
        progress,
        deadline: row.deadline,
        achievedAt: row.achieved_at,
        createdAt: row.created_at,
      }
    })

    setGoals(enriched)
    setLoading(false)
  }, [programId])

  useEffect(() => {
    loadGoals()
  }, [loadGoals])

  const createGoal = useCallback(
    async (exerciseId: string, goalType: GoalType, targetValue: number, deadline: string | null) => {
      const db = await getDb()
      const id = uuid()
      await db.execute(
        `INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, deadline) VALUES (?, ?, ?, ?, ?)`,
        [id, exerciseId, goalType, targetValue, deadline],
      )
      await loadGoals()
      return id
    },
    [loadGoals],
  )

  const updateGoal = useCallback(
    async (goalId: string, updates: { targetValue?: number; deadline?: string | null }) => {
      await withTransaction(async (db) => {
        const [goal] = await db.select<Omit<GoalRow, 'exercise_name'>[]>(
          `SELECT sg.id, sg.exercise_id, sg.goal_type, sg.target_value, sg.deadline, sg.achieved_at, sg.created_at
           FROM strength_goals sg
           JOIN exercises e ON sg.exercise_id = e.id
           JOIN days d ON e.day_id = d.id
           WHERE sg.id = ? AND d.program_id = ?`,
          [goalId, programId],
        )
        if (!goal) throw new Error('Goal no longer exists')
        const target = updates.targetValue ?? goal.target_value
        const deadline = updates.deadline === undefined ? goal.deadline : updates.deadline
        let achievedAt = goal.achieved_at
        if (achievedAt && target !== goal.target_value) {
          const sets = await completedGoalSets(db, programId, [goal.exercise_id])
          if (computeGoalCurrentValue(goal.goal_type, sets) < target) achievedAt = null
        }
        await db.execute(
          `UPDATE strength_goals SET target_value = ?, deadline = ?, achieved_at = ? WHERE id = ?`,
          [target, deadline, achievedAt, goalId],
        )
      })
      await loadGoals()
    },
    [loadGoals, programId],
  )

  const deleteGoal = useCallback(
    async (goalId: string) => {
      const db = await getDb()
      await db.execute(`DELETE FROM strength_goals WHERE id = ?`, [goalId])
      setGoals((prev) => prev.filter((g) => g.id !== goalId))
    },
    [],
  )

  const checkAchievements = useCallback(async () => {
    const db = await getDb()
    const achieved: GoalWithProgress[] = []

    for (const goal of goals) {
      if (!goal.achievedAt && goal.currentValue >= goal.targetValue) {
        const result = await db.execute(
          `UPDATE strength_goals SET achieved_at = datetime('now')
           WHERE id = ? AND target_value = ? AND achieved_at IS NULL`,
          [goal.id, goal.targetValue],
        )
        if (result.rowsAffected) achieved.push(goal)
      }
    }

    if (achieved.length > 0) {
      hapticMedium()
      await loadGoals()
    }

    return achieved
  }, [goals, loadGoals])

  return {
    goals,
    loading,
    createGoal,
    updateGoal,
    deleteGoal,
    checkAchievements,
    reload: loadGoals,
  }
}
