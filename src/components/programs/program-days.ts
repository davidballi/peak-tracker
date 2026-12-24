import type Database from '@tauri-apps/plugin-sql'
import { withTransaction } from '../../lib/db'
import { clampDayIndex } from '../../hooks/useProgram'
import { flushWorkoutWrites } from '../../hooks/useWorkoutLog'

export async function checkDayDeletion(db: Database, dayId: string) {
  // A preview creates a workout row even before a set or note is saved.
  // Check both paths: notes may belong to a workout OR an exercise, including archived lifts.
  const [result] = await db.select<Array<{ protected: number }>>(
    `WITH workouts AS (SELECT id FROM workout_logs WHERE day_id = ?),
          lifts AS (SELECT id FROM exercises WHERE day_id = ?)
     SELECT EXISTS (SELECT 1 FROM set_logs WHERE workout_log_id IN workouts OR exercise_id IN lifts)
         OR EXISTS (SELECT 1 FROM exercise_notes WHERE workout_log_id IN workouts OR exercise_id IN lifts)
         OR EXISTS (SELECT 1 FROM training_maxes WHERE exercise_id IN lifts)
         OR EXISTS (SELECT 1 FROM strength_goals WHERE exercise_id IN lifts) AS protected`,
    [dayId, dayId],
  )
  if (result.protected) {
    throw new Error('Cannot delete this day: it has saved sets, notes, training maxes or goals. Remove individual exercises instead to keep your history.')
  }
}

export async function changeDayOrder(programId: string, dayId: string, action: 'delete' | -1 | 1) {
  if (action === 'delete') await flushWorkoutWrites()
  return withTransaction(async (db) => {
    const days = await db.select<Array<{ id: string; day_index: number; current_day: number }>>(
      `SELECT d.id, d.day_index, p.current_day FROM days d JOIN programs p ON p.id = d.program_id
       WHERE d.program_id = ? ORDER BY d.day_index, d.rowid`, [programId],
    )
    const from = days.findIndex((day) => day.id === dayId)
    if (from < 0 || days.length < 2) throw new Error('Day order has changed. Reopen the program and try again.')
    const previousIndex = clampDayIndex(days[0].current_day, days.length)
    const workoutDayId = days[previousIndex].id
    const [day] = days.splice(from, 1)
    if (action === 'delete') {
      // Recheck under the write transaction in case a note arrived during confirmation.
      await checkDayDeletion(db, dayId)
      await db.execute('DELETE FROM workout_logs WHERE day_id = ?', [dayId])
      await db.execute('DELETE FROM days WHERE id = ?', [dayId])
    } else {
      days.splice(clampDayIndex(from + action, days.length + 1), 0, day)
    }
    for (const [index, item] of days.entries()) {
      if (item.day_index !== index) await db.execute('UPDATE days SET day_index = ? WHERE id = ?', [index, item.id])
    }
    const workoutIndex = workoutDayId === dayId && action === 'delete'
      ? clampDayIndex(previousIndex, days.length)
      : days.findIndex((item) => item.id === workoutDayId)
    await db.execute('UPDATE programs SET current_day = ? WHERE id = ?', [workoutIndex, programId])
    return action === 'delete' ? clampDayIndex(from, days.length) : days.indexOf(day)
  })
}
