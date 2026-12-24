import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from '@tauri-apps/plugin-sql'
import { reconcileProgramGoals, readProgramGoals } from './goal-progress'

let sqlite: DatabaseSync

const db = {
  select: async <T,>(sql: string, params: SQLInputValue[] = []): Promise<T> =>
    sqlite.prepare(sql).all(...params) as T,
  execute: async (sql: string, params: SQLInputValue[] = []) => ({
    rowsAffected: sqlite.prepare(sql).run(...params).changes,
  }),
}

async function inTransaction<T>(fn: (tx: typeof db) => Promise<T>): Promise<T> {
  sqlite.exec('BEGIN IMMEDIATE')
  try {
    const result = await fn(db)
    sqlite.exec('COMMIT')
    return result
  } catch (error) {
    sqlite.exec('ROLLBACK')
    throw error
  }
}

function reconcile(programId = 'p') {
  return inTransaction((tx) => reconcileProgramGoals(tx as unknown as Database, programId))
}

function read(programId = 'p') {
  return readProgramGoals(db as unknown as Database, programId)
}

function storedAchievement(goalId: string): string | null {
  return sqlite.prepare('SELECT achieved_at FROM strength_goals WHERE id = ?').get(goalId)?.achieved_at as string | null
}

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:')
  for (const name of ['001_initial_schema', '002_security_hardening', '008_archive_exercises', '014_add_block_cycle', '018_workout_layout']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${name}.sql`, 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO programs (id, name) VALUES ('p', 'Program'), ('other', 'Other');
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p', 0, 'Day'), ('od', 'other', 0, 'Other Day');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('e', 'd', 0, 'bench', 'Bench', 'absolute'),
      ('oe', 'od', 0, 'squat', 'Squat', 'absolute');
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle) VALUES
      ('w', 'p', 'd', 1, 0, 0), ('ow', 'other', 'od', 1, 0, 0);
    INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, created_at) VALUES
      ('g', 'e', 'weight', 200, '2026-01-01');
  `)
})

afterEach(() => sqlite.close())

describe('reconcileProgramGoals', () => {
  it('stamps the first qualifying set timestamp and returns the newly achieved goal', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s1', 'w', 'e', 0, 225, 1, 1, '2026-06-03 10:00:00'),
        ('s2', 'w', 'e', 1, 200, 1, 1, '2026-06-01 10:00:00'),
        ('s3', 'w', 'e', 2, 205, 1, 1, '2026-06-02 10:00:00');
    `)

    const result = await reconcile()
    expect(result.newlyAchieved).toEqual([
      { goalId: 'g', exerciseId: 'e', exerciseName: 'Bench', previousAchievedAt: null, achievedAt: '2026-06-01 10:00:00' },
    ])
    expect(result.goals.find((goal) => goal.id === 'g')).toMatchObject({
      currentValue: 225,
      achievedAt: '2026-06-01 10:00:00',
    })
    expect(storedAchievement('g')).toBe('2026-06-01 10:00:00')
  })

  it('keeps valid imported achievements and clears unsupported ones', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 225, 1, 1, '2026-06-01');
      INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, achieved_at) VALUES
        ('imported', 'e', 'weight', 200, '2025-01-01'),
        ('stale', 'e', 'weight', 300, '2025-01-01');
    `)

    const result = await reconcile()
    expect(result.goals.find((goal) => goal.id === 'imported')?.achievedAt).toBe('2025-01-01')
    expect(result.goals.find((goal) => goal.id === 'stale')?.achievedAt).toBeNull()
    expect(storedAchievement('imported')).toBe('2025-01-01')
    expect(storedAchievement('stale')).toBeNull()
    expect(result.changes.find((change) => change.goalId === 'stale')).toEqual(
      { goalId: 'stale', exerciseId: 'e', exerciseName: 'Bench', previousAchievedAt: '2025-01-01', achievedAt: null },
    )
  })

  it('clears achievements on edits and undo, then derives a fresh timestamp when re-achieved', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    await reconcile()
    expect(storedAchievement('g')).toBe('2026-06-01 10:00:00')

    sqlite.exec(`UPDATE set_logs SET weight = 199 WHERE id = 's'`)
    await reconcile()
    expect(storedAchievement('g')).toBeNull()

    sqlite.exec(`UPDATE set_logs SET weight = 200, logged_at = '2026-07-01 09:30:00' WHERE id = 's'`)
    await reconcile()
    expect(storedAchievement('g')).toBe('2026-07-01 09:30:00')

    sqlite.exec(`UPDATE set_logs SET is_completed = 0 WHERE id = 's'`)
    await reconcile()
    expect(storedAchievement('g')).toBeNull()

    sqlite.exec(`DELETE FROM set_logs WHERE id = 's'`)
    const result = await reconcile()
    expect(result.changes).toEqual([])
    expect(storedAchievement('g')).toBeNull()
  })

  it('never uses another program’s sets or rewrites another program’s goals', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('wrong-program-set', 'ow', 'e', 0, 500, 1, 1, '2026-01-01'),
        ('other-set', 'ow', 'oe', 0, 500, 1, 1, '2026-01-01');
      INSERT INTO strength_goals (id, exercise_id, goal_type, target_value) VALUES ('og', 'oe', 'weight', 200);
    `)

    const result = await reconcile('p')
    expect(result.goals.find((goal) => goal.id === 'g')?.achievedAt).toBeNull()
    expect(storedAchievement('g')).toBeNull()
    expect(storedAchievement('og')).toBeNull()
    expect((await read('other')).find((goal) => goal.id === 'og')?.achievedAt).toBe('2026-01-01')
  })

  it('rolls back earlier reconciliation writes when a later update fails', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s1', 'w', 'e', 0, 200, 1, 1, '2026-06-01'),
        ('s2', 'w', 'e', 1, 201, 1, 1, '2026-06-02');
      INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, created_at) VALUES
        ('first', 'e', 'weight', 200, '2026-01-02'),
        ('reject', 'e', 'weight', 201, '2026-01-01');
      CREATE TRIGGER reject_second BEFORE UPDATE OF achieved_at ON strength_goals
      WHEN NEW.id = 'reject' BEGIN SELECT RAISE(ABORT, 'Rejected achievement'); END;
    `)

    await expect(reconcile()).rejects.toThrow('Rejected achievement')
    expect(storedAchievement('first')).toBeNull()
    expect(storedAchievement('reject')).toBeNull()
  })
})

describe('readProgramGoals', () => {
  it('derives effective achievements without writing to the database', async () => {
    sqlite.exec(`
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
        ('s', 'w', 'e', 0, 200, 1, 1, '2026-06-01 10:00:00');
    `)
    const goals = await read()
    expect(goals.find((goal) => goal.id === 'g')).toMatchObject({
      currentValue: 200,
      progress: 100,
      achievedAt: '2026-06-01 10:00:00',
    })
    expect(storedAchievement('g')).toBeNull()
  })
})