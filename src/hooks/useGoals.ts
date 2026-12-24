import { useState, useEffect, useCallback, useRef } from 'react'
import { v4 as uuid } from 'uuid'
import { getDb, withTransaction, withWriteLock } from '../lib/db'
import {
  readProgramGoals,
  reconcileProgramGoals,
  type ReconciledProgramGoal,
} from '../lib/goal-progress'
import { hapticMedium } from '../lib/haptics'
import { createLatestRequest } from '../lib/history-stats'
import type { GoalType } from '../types/goal'

export type GoalWithProgress = ReconciledProgramGoal

export interface UseGoalsResult {
  goals: GoalWithProgress[]
  loading: boolean
  error: string | null
  createGoal: (
    exerciseId: string,
    goalType: GoalType,
    targetValue: number,
    deadline: string | null,
  ) => Promise<string>
  updateGoal: (
    goalId: string,
    updates: { targetValue?: number; deadline?: string | null },
  ) => Promise<void>
  deleteGoal: (goalId: string) => Promise<void>
  checkAchievements: () => Promise<GoalWithProgress[]>
  retry: () => Promise<void>
  reload: () => Promise<void>
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function useGoals(programId: string): UseGoalsResult {
  const [goals, setGoals] = useState<GoalWithProgress[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requests = useRef(createLatestRequest())

  const loadGoals = useCallback(async () => {
    const request = requests.current.begin()
    setLoading(true)
    setError(null)
    try {
      const db = await getDb()
      const next = await readProgramGoals(db, programId)
      if (request.isCurrent()) setGoals(next)
    } catch (err) {
      if (request.isCurrent()) {
        // A failed reload must not leave another program's goals on screen.
        setGoals([])
        setError(errorMessage(err, 'Unable to load goals'))
      }
    } finally {
      if (request.isCurrent()) setLoading(false)
    }
  }, [programId])

  useEffect(() => {
    void loadGoals()
    return () => requests.current.invalidate()
  }, [loadGoals])

  const createGoal = useCallback(
    async (exerciseId: string, goalType: GoalType, targetValue: number, deadline: string | null) => {
      const id = uuid()
      setError(null)
      try {
        await withTransaction(async (db) => {
          const [exercise] = await db.select<Array<{ id: string }>>(
            `SELECT e.id FROM exercises e
             JOIN days d ON e.day_id = d.id
             WHERE e.id = ? AND d.program_id = ?`,
            [exerciseId, programId],
          )
          if (!exercise) throw new Error('Exercise not found in this program')
          await db.execute(
            `INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, deadline) VALUES (?, ?, ?, ?, ?)`,
            [id, exerciseId, goalType, targetValue, deadline],
          )
          await reconcileProgramGoals(db, programId)
        })
        await loadGoals()
        return id
      } catch (err) {
        setError(errorMessage(err, 'Unable to create goal'))
        throw err
      }
    },
    [loadGoals, programId],
  )

  const updateGoal = useCallback(
    async (goalId: string, updates: { targetValue?: number; deadline?: string | null }) => {
      setError(null)
      try {
        await withTransaction(async (db) => {
          const [goal] = await db.select<Array<{
            id: string
            target_value: number
            deadline: string | null
            achieved_at: string | null
          }>>(
            `SELECT sg.id, sg.target_value, sg.deadline, sg.achieved_at
             FROM strength_goals sg
             JOIN exercises e ON sg.exercise_id = e.id
             JOIN days d ON e.day_id = d.id
             WHERE sg.id = ? AND d.program_id = ?`,
            [goalId, programId],
          )
          if (!goal) throw new Error('Goal no longer exists')
          const target = updates.targetValue ?? goal.target_value
          const deadline = updates.deadline === undefined ? goal.deadline : updates.deadline
          const targetChanged = target !== goal.target_value
          await db.execute(
            `UPDATE strength_goals SET target_value = ?, deadline = ?, achieved_at = ? WHERE id = ?`,
            [target, deadline, targetChanged ? null : goal.achieved_at, goalId],
          )
          // Re-evaluate invalidation/re-achievement using the edited target.
          await reconcileProgramGoals(db, programId)
        })
        await loadGoals()
      } catch (err) {
        setError(errorMessage(err, 'Unable to update goal'))
        throw err
      }
    },
    [loadGoals, programId],
  )

  const deleteGoal = useCallback(
    async (goalId: string) => {
      setError(null)
      try {
        await withWriteLock(async () => {
          const db = await getDb()
          await db.execute(
            `DELETE FROM strength_goals
             WHERE id = ? AND exercise_id IN (
               SELECT e.id FROM exercises e
               JOIN days d ON e.day_id = d.id
               WHERE d.program_id = ?
             )`,
            [goalId, programId],
          )
        })
        setGoals((prev) => prev.filter((goal) => goal.id !== goalId))
      } catch (err) {
        setError(errorMessage(err, 'Unable to delete goal'))
      }
    },
    [programId],
  )

  const checkAchievements = useCallback(async () => {
    const request = requests.current.begin()
    setError(null)
    try {
      const result = await withTransaction((db) => reconcileProgramGoals(db, programId))
      const current = request.isCurrent()
      if (current) setGoals(result.goals)
      if (current && result.newlyAchieved.length > 0) void hapticMedium()
      if (!current) return []
      return result.newlyAchieved
        .map((change) => result.goals.find((goal) => goal.id === change.goalId))
        .filter((goal): goal is GoalWithProgress => goal !== undefined)
    } catch (err) {
      if (request.isCurrent()) setError(errorMessage(err, 'Unable to check goal achievements'))
      return []
    } finally {
      if (request.isCurrent()) setLoading(false)
    }
  }, [programId])

  const retry = useCallback(async () => {
    await checkAchievements()
  }, [checkAchievements])

  return {
    goals,
    loading,
    error,
    createGoal,
    updateGoal,
    deleteGoal,
    checkAchievements,
    retry,
    reload: loadGoals,
  }
}
