import { v4 as uuid } from 'uuid'
import type Database from '@tauri-apps/plugin-sql'
import { withTransaction } from './db'
import { estimatedOneRepMax, roundToNearest5 } from './calc'
import { ATHLETIC_ID } from './athletic'

const MAX_TM_INCREASE_RATIO = 1.2

function validatePosition(blockNum: number, cycle: number) {
  if (!Number.isSafeInteger(blockNum) || blockNum < 1 || blockNum >= Number.MAX_SAFE_INTEGER
    || !Number.isSafeInteger(cycle) || cycle < 0 || cycle >= Number.MAX_SAFE_INTEGER) {
    throw new Error('Invalid block or cycle.')
  }
}

async function validateProgram(db: Database, programId: string, blockNum: number, cycle: number) {
  validatePosition(blockNum, cycle)
  const rows = await db.select<Array<{ block_num: number; cycle: number; source_template_id: string | null }>>(
    'SELECT block_num, cycle, source_template_id FROM programs WHERE id = ?', [programId],
  )
  if (!rows.length) throw new Error('Program not found.')
  const { block_num: currentBlock, cycle: currentCycle } = rows[0]
  validatePosition(currentBlock, currentCycle)
  if (currentBlock !== blockNum || currentCycle !== cycle) {
    throw new Error('Stale block request. Refresh the program and try again.')
  }
  return rows[0].source_template_id
}

function validateMax(value: number | null, name: string): asserts value is number {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid training max for ${name}. Set a positive training max and try again.`)
  }
}

async function getWaveExercises(db: Database, programId: string) {
  const rows = await db.select<Array<{ id: string; name: string; current_max: number | null }>>(
    `SELECT e.id, e.name, COALESCE(
       (SELECT tm.value FROM training_maxes tm WHERE tm.exercise_id = e.id
        ORDER BY tm.created_at DESC, tm.rowid DESC LIMIT 1), wc.base_max
     ) AS current_max
     FROM exercises e JOIN days d ON e.day_id = d.id
     LEFT JOIN wave_configs wc ON wc.exercise_id = e.id
     WHERE d.program_id = ? AND e.is_wave = 1 AND e.archived_at IS NULL`,
    [programId],
  )
  return rows.map(({ id, name, current_max: currentMax }) => {
    validateMax(currentMax, name)
    return { id, name, currentMax }
  })
}

/**
 * Advance to the next block: auto-calculate new TMs from this cycle's
 * Week 3 logs (capped at +20%), then bump the program pointer.
 */
export async function advanceBlock(
  programId: string,
  blockNum: number,
  cycle: number,
): Promise<void> {
  await withTransaction(async (db) => {
    const template = await validateProgram(db, programId, blockNum, cycle)
    const waveExercises = await getWaveExercises(db, programId)
    for (const ex of waveExercises) {
      const currentMax = ex.currentMax
      if (template === ATHLETIC_ID) {
        await db.execute(
          `INSERT INTO training_maxes (id, exercise_id, value, block_num, source) VALUES (?, ?, ?, ?, 'carry')`,
          [uuid(), ex.id, currentMax, blockNum + 1],
        )
        continue
      }
      let bestE1rm = currentMax

      const rows = await db.select<Array<{ weight: number; reps: number }>>(
        `SELECT sl.weight, sl.reps FROM set_logs sl
         JOIN workout_logs wl ON sl.workout_log_id = wl.id
         WHERE wl.program_id = ? AND sl.exercise_id = ? AND wl.block_num = ? AND wl.cycle = ?
           AND wl.week_index = 2
           AND sl.weight IS NOT NULL AND sl.reps IS NOT NULL AND sl.weight > 0 AND sl.reps > 0
           AND sl.is_completed = 1`,
        [programId, ex.id, blockNum, cycle],
      )

      for (const r of rows) {
        const e1rm = estimatedOneRepMax(r.weight, r.reps)
        if (e1rm > bestE1rm) bestE1rm = e1rm
      }

      const newTm = bestE1rm > currentMax
        ? roundToNearest5(Math.min(bestE1rm, currentMax * MAX_TM_INCREASE_RATIO))
        : roundToNearest5(currentMax + 5)
      validateMax(newTm, ex.name)

      await db.execute(
        `INSERT INTO training_maxes (id, exercise_id, value, block_num, source) VALUES (?, ?, ?, ?, 'auto')`,
        [uuid(), ex.id, newTm, blockNum + 1],
      )
    }

    await db.execute(
      `UPDATE programs SET block_num = block_num + 1, current_week = 0, current_day = 0 WHERE id = ?`,
      [programId],
    )
  })
}

/**
 * Step back one block. Restores the target block's TMs by appending new
 * rows (training_maxes is append-only) and increments the program's cycle
 * so the re-run gets fresh workout logs instead of resuming old ones.
 */
export async function rollbackBlock(
  programId: string,
  blockNum: number,
  cycle: number,
): Promise<void> {
  await withTransaction(async (db) => {
    await validateProgram(db, programId, blockNum, cycle)
    if (blockNum === 1) throw new Error('Cannot roll back from block 1.')
    const target = blockNum - 1
    const waveExercises = await getWaveExercises(db, programId)
    for (const ex of waveExercises) {
      const rows = await db.select<Array<{ value: number }>>(
        `SELECT value FROM training_maxes
         WHERE exercise_id = ? AND block_num <= ?
         ORDER BY block_num DESC, created_at DESC, rowid DESC LIMIT 1`,
        [ex.id, target],
      )
      if (rows.length === 0) continue
      validateMax(rows[0].value, ex.name)
      if (rows[0].value === ex.currentMax) continue

      await db.execute(
        `INSERT INTO training_maxes (id, exercise_id, value, block_num, source) VALUES (?, ?, ?, ?, 'rollback')`,
        [uuid(), ex.id, rows[0].value, target],
      )
    }

    await db.execute(
      `UPDATE programs SET block_num = block_num - 1, current_week = 0, current_day = 0, cycle = cycle + 1 WHERE id = ?`,
      [programId],
    )
  })
}
