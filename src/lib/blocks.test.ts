/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import type Database from '@tauri-apps/plugin-sql'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advanceBlock, rollbackBlock } from './blocks'

const state = vi.hoisted(() => ({
  db: null as unknown as Database,
  sqlite: null as unknown as DatabaseSync,
  queue: Promise.resolve() as Promise<unknown>,
}))
vi.mock('./db', () => ({
  withTransaction: (fn: (db: Database) => Promise<unknown>) => {
    const result = state.queue.then(async () => {
      state.sqlite.exec('BEGIN')
      try {
        const value = await fn(state.db)
        state.sqlite.exec('COMMIT')
        return value
      } catch (error) {
        state.sqlite.exec('ROLLBACK')
        throw error
      }
    })
    state.queue = result.catch(() => undefined)
    return result
  },
}))

function rows(sql: string) { return state.sqlite.prepare(sql).all() }
function snapshot() {
  return { programs: rows('SELECT * FROM programs'), maxes: rows('SELECT * FROM training_maxes') }
}
function tm(id: string, exercise: string, value: number, block = 3) {
  state.sqlite.prepare(`INSERT INTO training_maxes (id, exercise_id, value, block_num, created_at)
    VALUES (?, ?, ?, ?, '2026-01-01 00:00:00')`).run(id, exercise, value, block)
}
function setting(key: string, value: string) {
  state.sqlite.prepare('INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)').run(key, value)
}
function log(id: string, weight: number, reps: number, cycle = 2, block = 3, week = 2, completed = 1, program = 'p') {
  state.sqlite.prepare('INSERT OR IGNORE INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, program, program === 'p' ? 'd' : 'other-day', block, week, cycle)
  const workout = state.sqlite.prepare('SELECT id FROM workout_logs WHERE program_id = ? AND block_num = ? AND week_index = ? AND cycle = ?')
    .get(program, block, week, cycle) as { id: string }
  state.sqlite.prepare('INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed) VALUES (?, ?, ?, 0, ?, ?, ?)')
    .run(id, workout.id, 'a', weight, reps, completed)
}

beforeEach(() => {
  state.queue = Promise.resolve()
  state.sqlite = new DatabaseSync(':memory:')
  state.sqlite.exec('PRAGMA foreign_keys = ON')
  state.db = {
    execute: async (sql: string, params: unknown[] = []) => {
      const result = state.sqlite.prepare(sql).run(...params as never[])
      return { rowsAffected: Number(result.changes), lastInsertId: Number(result.lastInsertRowid) }
    },
    select: async (sql: string, params: unknown[] = []) => state.sqlite.prepare(sql).all(...params as never[]),
  } as unknown as Database
  for (const name of ['001_initial_schema', '008_archive_exercises', '014_add_block_cycle']) {
    state.sqlite.exec(readFileSync(new URL(`../../src-tauri/migrations/${name}.sql`, import.meta.url), 'utf8'))
  }
  state.sqlite.exec(`
    INSERT INTO programs (id, name, block_num, cycle, current_week, current_day) VALUES ('p', 'Program', 3, 2, 2, 1), ('other', 'Other', 1, 0, 0, 0);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p', 0, 'Day'), ('other-day', 'other', 0, 'Other');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, is_wave, archived_at) VALUES
      ('a', 'd', 0, 'squat', 'Squat', 'absolute', 1, NULL),
      ('b', 'd', 1, 'bench', 'Bench', 'absolute', 1, NULL),
      ('archived', 'd', 2, 'old', 'Old', 'absolute', 1, '2026-01-01'),
      ('accessory', 'd', 3, 'row', 'Row', 'acc', 0, NULL),
      ('foreign', 'other-day', 0, 'press', 'Press', 'absolute', 1, NULL);
    INSERT INTO wave_configs (id, exercise_id, base_max) VALUES ('wa', 'a', 200), ('wb', 'b', 100),
      ('wc', 'archived', 0), ('wd', 'accessory', 0), ('we', 'foreign', 0);
  `)
})
afterEach(() => state.sqlite.close())

describe('advanceBlock', () => {
  it('leaves existing history intact when migration 006 moved workouts onto the next block', async () => {
    state.sqlite.exec("UPDATE programs SET block_num = 5, cycle = 0 WHERE id = 'p'")
    log('old-first-block', 185, 5, 0, 6, 0)
    log('old-other-cycle', 195, 5, 1, 6, 0)
    await advanceBlock('p', 5, 0)
    expect(rows("SELECT block_num, cycle FROM programs WHERE id = 'p'")).toEqual([{ block_num: 6, cycle: 2 }])
    expect(rows('SELECT cycle, weight FROM workout_logs JOIN set_logs ON workout_logs.id = workout_log_id ORDER BY cycle'))
      .toEqual([{ cycle: 0, weight: 185 }, { cycle: 1, weight: 195 }])
  })

  it('carries Athletic maxes forward without inferring increases from plus sets or using TM settings', async () => {
    state.sqlite.exec(`INSERT INTO program_templates (id, name) VALUES ('531-athletic-v1','Athletic');
      UPDATE programs SET source_template_id = '531-athletic-v1' WHERE id = 'p'`)
    setting('tm_rule_default', 'fixed')
    setting('tm_increment_default', '100')
    setting('tm_percent_default', '50')
    tm('manual', 'a', 220)
    log('plus', 210, 10)
    await advanceBlock('p', 3, 2)
    expect(rows('SELECT value FROM training_maxes WHERE block_num = 4 ORDER BY exercise_id'))
      .toEqual([{ value: 220 }, { value: 100 }])
  })

  it('uses default e1RM progression when settings are absent', async () => {
    tm('current', 'a', 200)
    log('plus', 200, 3)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 220 }])
  })

  it('falls back to e1RM when the persisted strategy is invalid', async () => {
    setting('tm_rule_default', 'sometimes')
    setting('tm_increment_default', '100')
    setting('tm_percent_default', '50')
    tm('current', 'a', 200)
    log('plus', 200, 3)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 220 }])
  })

  it.each([['fixed', 305], ['percent', 310]] as const)('uses the default %s increment when its setting is missing', async (rule, expected) => {
    setting('tm_rule_default', rule)
    tm('current', 'a', 300)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: expected }])
  })

  it.each([
    ['fixed', 'tm_increment_default', '0', 305],
    ['fixed', 'tm_increment_default', 'not-a-number', 305],
    ['percent', 'tm_percent_default', '-1', 310],
    ['percent', 'tm_percent_default', 'Infinity', 310],
  ] as const)('falls back to the default %s increment for invalid setting %s', async (rule, key, value, expected) => {
    setting('tm_rule_default', rule)
    setting(key, value)
    tm('current', 'a', 300)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: expected }])
  })

  it('uses the persisted fixed increment as stored lb, independent of units and e1RM', async () => {
    setting('tm_rule_default', 'fixed')
    setting('tm_increment_default', '12')
    setting('unit_system', 'kg')
    tm('current', 'a', 200)
    log('plus', 400, 10)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 210 }])
  })

  it('uses the persisted percent of the current TM, independent of e1RM', async () => {
    setting('tm_rule_default', 'percent')
    setting('tm_percent_default', '10')
    tm('current', 'a', 200)
    log('plus', 400, 10)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 220 }])
  })

  it.each(['e1rm', 'fixed', 'percent'] as const)('enforces the 20 percent cap after rounding for %s', async (rule) => {
    setting('tm_rule_default', rule)
    if (rule === 'e1rm') log('huge', 500, 10)
    if (rule === 'fixed') setting('tm_increment_default', '100')
    if (rule === 'percent') setting('tm_percent_default', '50')
    tm('current', 'a', 201)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 240 }])
  })

  it.each(['e1rm', 'fixed', 'percent'] as const)('does not let rounding decrease a fractional TM with %s', async (rule) => {
    setting('tm_rule_default', rule)
    if (rule === 'e1rm') log('small-gain', 201, 1)
    if (rule === 'fixed') setting('tm_increment_default', '1')
    if (rule === 'percent') setting('tm_percent_default', '0.1')
    tm('current', 'a', 200.1)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 200.1 }])
  })

  it.each([1670, 1999.9, 2000])('keeps a %s lb max within the logging limit after a big week three', async current => {
    tm('current', 'a', current)
    log('big', 1900, 10)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a' AND source = 'auto'")).toEqual([{ value: 2000 }])
  })

  it('uses latest authoritative TM with same-second tie breaking and base fallback, without UI data', async () => {
    tm('old', 'a', 250)
    tm('latest', 'a', 300)
    await expect(advanceBlock('p', 3, 2)).resolves.toBeUndefined()
    expect(rows("SELECT exercise_id, value, block_num FROM training_maxes WHERE source = 'auto' ORDER BY exercise_id")).toEqual([
      { exercise_id: 'a', value: 305, block_num: 4 },
      { exercise_id: 'b', value: 105, block_num: 4 },
    ])
    expect(rows("SELECT block_num, cycle, current_week, current_day FROM programs WHERE id = 'p'")).toEqual([
      { block_num: 4, cycle: 2, current_week: 0, current_day: 0 },
    ])
  })

  it.each([[200, 3, 220], [400, 10, 240], [100, 1, 205]])('preserves Epley, cap and +5 formula for %s x %s', async (weight, reps, expected) => {
    log('valid', weight, reps)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a'")).toEqual([{ value: expected }])
  })

  it('only considers completed positive Week 3 sets for this program, block and cycle', async () => {
    log('old-cycle', 500, 10, 1)
    log('old-block', 500, 10, 2, 2)
    log('wrong-week', 500, 10, 2, 3, 1)
    log('incomplete', 500, 10, 2, 3, 2, 0)
    log('other-program', 500, 10, 2, 3, 2, 1, 'other')
    log('zero-reps', 500, 0)
    log('negative-weight', -500, 10)
    await advanceBlock('p', 3, 2)
    expect(rows("SELECT value FROM training_maxes WHERE exercise_id = 'a'")).toEqual([{ value: 205 }])
  })
})

describe('rollbackBlock', () => {
  it('restores latest target-block TM (rowid breaks same-second ties), appends and starts a fresh cycle', async () => {
    tm('earlier-block', 'a', 150, 1)
    tm('old-target', 'a', 180, 2)
    tm('latest-target', 'a', 185, 2)
    tm('current', 'a', 210)
    const before = rows('SELECT * FROM training_maxes')
    await rollbackBlock('p', 3, 2)
    expect(rows("SELECT exercise_id, value, block_num FROM training_maxes WHERE source = 'rollback'")).toEqual([
      { exercise_id: 'a', value: 185, block_num: 2 },
    ])
    expect(rows("SELECT * FROM training_maxes WHERE source = 'manual'")).toEqual(before)
    expect(rows("SELECT block_num, cycle, current_week, current_day FROM programs WHERE id = 'p'")).toEqual([
      { block_num: 2, cycle: 3, current_week: 0, current_day: 0 },
    ])
  })

  it('retains current max when no historical max exists and skips equal historical max', async () => {
    tm('current-only', 'a', 250)
    tm('equal', 'b', 100, 1)
    const before = rows('SELECT * FROM training_maxes')
    await rollbackBlock('p', 3, 2)
    expect(rows('SELECT * FROM training_maxes')).toEqual(before)
  })

  it('rejects old-cycle rollback after returning to the same block', async () => {
    await rollbackBlock('p', 3, 2)
    await advanceBlock('p', 2, 3)
    const before = snapshot()
    await expect(rollbackBlock('p', 3, 2)).rejects.toThrow(/stale/i)
    expect(snapshot()).toEqual(before)
  })

  it('rejects block 1', async () => {
    state.sqlite.exec("UPDATE programs SET block_num = 1 WHERE id = 'p'")
    const before = snapshot()
    await expect(rollbackBlock('p', 1, 2)).rejects.toThrow(/block 1/i)
    expect(snapshot()).toEqual(before)
  })

  it('rejects an invalid historical TM atomically', async () => {
    tm('bad-history', 'a', 0, 2)
    tm('current', 'a', 200)
    const before = snapshot()
    await expect(rollbackBlock('p', 3, 2)).rejects.toThrow(/training max/i)
    expect(snapshot()).toEqual(before)
  })
})

describe.each([['advance', advanceBlock], ['rollback', rollbackBlock]] as const)('%s transaction contract', (_name, action) => {
  it('serializes concurrent requests and rejects the stale one', async () => {
    tm('historical-a', 'a', 180, 2)
    tm('current-a', 'a', 200)
    const results = await Promise.allSettled([action('p', 3, 2), action('p', 3, 2)])
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected'])
    expect((results[1] as PromiseRejectedResult).reason.message).toMatch(/stale/i)
    expect(rows("SELECT COUNT(*) AS n FROM training_maxes WHERE source != 'manual'")).toEqual([{ n: action === advanceBlock ? 2 : 1 }])
  })

  it.each(['mid TM', 'final update'])('rolls back every write on %s failure and permits retry', async (failure) => {
    tm('historical-a', 'a', 180, 2)
    tm('historical-b', 'b', 80, 2)
    tm('current-a', 'a', 200)
    tm('current-b', 'b', 100)
    state.sqlite.exec(failure === 'mid TM'
      ? `CREATE TRIGGER fail BEFORE INSERT ON training_maxes WHEN (SELECT COUNT(*) FROM training_maxes WHERE source != 'manual') = 1 BEGIN SELECT RAISE(ABORT, 'injected'); END`
      : `CREATE TRIGGER fail BEFORE UPDATE ON programs BEGIN SELECT RAISE(ABORT, 'injected'); END`)
    const before = snapshot()
    await expect(action('p', 3, 2)).rejects.toThrow('injected')
    expect(snapshot()).toEqual(before)
    state.sqlite.exec('DROP TRIGGER fail')
    await action('p', 3, 2)
    expect(rows("SELECT COUNT(*) AS n FROM training_maxes WHERE source != 'manual'")).toEqual([{ n: 2 }])
  })

  it.each([[2, 2], [3, 1]])('rejects stale block/cycle %s/%s', async (block, cycle) => {
    const before = snapshot()
    await expect(action('p', block, cycle)).rejects.toThrow(/stale/i)
    expect(snapshot()).toEqual(before)
  })

  it.each([[0, 2], [-1, 2], [1.5, 2], [NaN, 2], [Infinity, 2], [3, -1], [3, 0.5], [3, NaN], [3, undefined], [Number.MAX_SAFE_INTEGER, 2], [3, Number.MAX_SAFE_INTEGER]])('rejects invalid block/cycle %s/%s', async (block, cycle) => {
    const before = snapshot()
    await expect(action('p', block as number, cycle as number)).rejects.toThrow(/invalid/i)
    expect(snapshot()).toEqual(before)
  })

  it('rejects missing program', async () => {
    await expect(action('missing', 3, 2)).rejects.toThrow(/program.*not found/i)
  })

  it.each([0, -5, 2001, Infinity])('rejects invalid authoritative TM %s without falling back', async (value) => {
    tm('invalid', 'b', value)
    const before = snapshot()
    await expect(action('p', 3, 2)).rejects.toThrow(/training max/i)
    expect(snapshot()).toEqual(before)
  })

  it('rejects missing config and TM for an active wave exercise', async () => {
    state.sqlite.exec("DELETE FROM wave_configs WHERE exercise_id = 'b'")
    const before = snapshot()
    await expect(action('p', 3, 2)).rejects.toThrow(/training max/i)
    expect(snapshot()).toEqual(before)
  })

  it('rejects invalid fallback TM', async () => {
    state.sqlite.exec("UPDATE wave_configs SET base_max = 0 WHERE exercise_id = 'b'")
    await expect(action('p', 3, 2)).rejects.toThrow(/training max/i)
  })
})
