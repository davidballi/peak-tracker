/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Database from '@tauri-apps/plugin-sql'
import { createProgramFromBuilder, forkTemplate, seedIfNeeded } from './seed'
import type { GeneratedProgram } from './program-generator'

const state = vi.hoisted(() => ({ db: null as unknown as Database, sqlite: null as unknown as DatabaseSync, depth: 0 }))
vi.mock('./db', () => ({
  getDb: async () => state.db,
  withWriteLock: async (fn: () => Promise<unknown>) => fn(),
  withTransaction: async (fn: (db: Database) => Promise<unknown>) => {
    if (state.depth) throw new Error('Nested transaction')
    state.depth++
    state.sqlite.exec('BEGIN')
    try {
      const result = await fn(state.db)
      state.sqlite.exec('COMMIT')
      return result
    } catch (error) {
      state.sqlite.exec('ROLLBACK')
      throw error
    } finally {
      state.depth--
    }
  },
}))

function migration(name: string) {
  state.sqlite.exec(readFileSync(new URL(`../../src-tauri/migrations/${name}.sql`, import.meta.url), 'utf8'))
}
function rows(sql: string) { return state.sqlite.prepare(sql).all() }
function fixture() {
  state.sqlite.exec(`
    INSERT INTO program_templates (id, name) VALUES ('peak-strength-v1', 'Wave');
    INSERT INTO programs (id, name, source_template_id, is_active) VALUES ('p', 'Custom name', 'peak-strength-v1', 1);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('empty', 'p', 0, 'Empty'), ('ohp', 'p', 1, 'Renamed'), ('squat', 'p', 2, 'Renamed');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('s', 'squat', 0, 'squat', 'Custom squat', 'absolute'),
      ('o', 'ohp', 0, 'ohp', 'Custom press', 'absolute'),
      ('a', 'ohp', 8, 'row', 'Custom row', 'acc');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, archived_at)
      VALUES ('archived', 'ohp', 100, 'old', 'Archived', 'acc', '2026-01-01');
  `)
}

beforeEach(() => {
  state.sqlite = new DatabaseSync(':memory:')
  state.sqlite.exec('PRAGMA foreign_keys = ON')
  state.db = {
    execute: async (sql: string, params: unknown[] = []) => state.sqlite.prepare(sql).run(...params as never[]),
    select: async (sql: string, params: unknown[] = []) => state.sqlite.prepare(sql).all(...params as never[]),
  } as unknown as Database
  migration('001_initial_schema')
  migration('008_archive_exercises')
})
afterEach(() => state.sqlite.close())

describe('SQLite migration regressions', () => {
  it('upgrades empty and reordered days using live lift identity', () => {
    fixture()
    migration('011_knee_resilience_revision_fixed')
    migration('012_add_landmine_press_fixed')
    expect(rows("SELECT exercise_key, day_id FROM exercises WHERE exercise_key IN ('spanish_squat_iso', 'side_lying_abd', 'landmine_press') ORDER BY exercise_key")).toEqual([
      { exercise_key: 'landmine_press', day_id: 'ohp' },
      { exercise_key: 'side_lying_abd', day_id: 'ohp' },
      { exercise_key: 'spanish_squat_iso', day_id: 'squat' },
    ])
    expect(rows("SELECT * FROM exercises WHERE day_id = 'empty'")).toEqual([])
    expect(rows("SELECT exercise_index FROM exercises WHERE exercise_key = 'side_lying_abd'")).toEqual([{ exercise_index: 10 }])
    const snapshot = rows('SELECT * FROM exercises ORDER BY id')
    migration('011_knee_resilience_revision_fixed')
    migration('012_add_landmine_press_fixed')
    expect(rows('SELECT * FROM exercises ORDER BY id')).toEqual(snapshot)
  })

  it.each(['archived lifts', 'custom programs'])('does not target %s', (scenario) => {
    fixture()
    state.sqlite.exec(scenario === 'archived lifts'
      ? "UPDATE exercises SET archived_at = '2026-01-01' WHERE id IN ('o', 's')"
      : 'UPDATE programs SET source_template_id = NULL')
    migration('011_knee_resilience_revision_fixed')
    migration('012_add_landmine_press_fixed')
    expect(rows('SELECT COUNT(*) AS n FROM exercises')).toEqual([{ n: 4 }])
  })

  it('startup preserves distinct same-slot exercises and both histories', async () => {
    fixture()
    state.sqlite.exec(`
      UPDATE exercises SET exercise_index = 0 WHERE id = 'a';
      INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES ('w', 'p', 'ohp', 1, 0);
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight) VALUES ('l1', 'w', 'o', 0, 100), ('l2', 'w', 'a', 0, 50);
      INSERT INTO exercise_templates (id, template_id, day_index, exercise_index, exercise_key, name, category) VALUES
        ('peak-strength-v1_d0_e0', 'peak-strength-v1', 0, 0, 'squat', 'Squat', 'absolute'),
        ('legacy-uuid', 'peak-strength-v1', 0, 0, 'row', 'Row', 'acc');
    `)
    const exercises = rows('SELECT * FROM exercises ORDER BY id')
    const logs = rows('SELECT * FROM set_logs ORDER BY id')
    const templates = rows("SELECT * FROM exercise_templates WHERE template_id = 'peak-strength-v1' ORDER BY id")
    await seedIfNeeded()
    expect(rows('SELECT * FROM exercises ORDER BY id')).toEqual(exercises)
    expect(rows('SELECT * FROM set_logs ORDER BY id')).toEqual(logs)
    expect(rows("SELECT * FROM exercise_templates WHERE template_id = 'peak-strength-v1' ORDER BY id")).toEqual(templates)
  })

  it('repairs active gaps and collisions without changing identity, customization or history', async () => {
    fixture()
    state.sqlite.exec(`
      UPDATE exercises SET exercise_index = 0 WHERE id = 'a';
      INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES ('w', 'p', 'ohp', 1, 0);
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight) VALUES ('l1', 'w', 'o', 0, 100), ('l2', 'w', 'a', 0, 50);
      INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('tm', 'a', 123, 1);
    `)
    const history = rows('SELECT * FROM set_logs ORDER BY id')
    const maxes = rows('SELECT * FROM training_maxes')
    migration('015_normalize_active_exercise_indices')
    await seedIfNeeded()
    await seedIfNeeded()
    expect(rows("SELECT id, exercise_index, name FROM exercises WHERE day_id = 'ohp' AND archived_at IS NULL ORDER BY exercise_index")).toEqual([
      { id: 'o', exercise_index: 0, name: 'Custom press' },
      { id: 'a', exercise_index: 1, name: 'Custom row' },
    ])
    expect(rows('SELECT * FROM set_logs ORDER BY id')).toEqual(history)
    expect(rows('SELECT * FROM training_maxes')).toEqual(maxes)
    expect(rows("SELECT exercise_index FROM exercises WHERE id = 'archived'")).toEqual([{ exercise_index: 100 }])
    const repaired = rows('SELECT * FROM exercises ORDER BY id')
    migration('015_normalize_active_exercise_indices')
    expect(rows('SELECT * FROM exercises ORDER BY id')).toEqual(repaired)
  })

  it('forward repair preserves a customized, logged accessory previously placed on the wrong day', () => {
    fixture()
    state.sqlite.exec(`
      INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, note)
        VALUES ('misplaced', 'squat', 12, 'landmine_press', 'My custom press', 'acc', 7, 'My cue');
      INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES ('w', 'p', 'squat', 1, 0);
      INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight) VALUES ('l', 'w', 'misplaced', 0, 65);
      INSERT INTO exercise_notes (id, exercise_id, note) VALUES ('n', 'misplaced', 'Personal');
      INSERT INTO strength_goals (id, exercise_id, target_value) VALUES ('g', 'misplaced', 80);
    `)
    const logs = rows('SELECT * FROM set_logs')
    const notes = rows('SELECT * FROM exercise_notes')
    const goals = rows('SELECT * FROM strength_goals')
    migration('015_normalize_active_exercise_indices')
    expect(rows("SELECT id, day_id, name, sets, note, exercise_index FROM exercises WHERE id = 'misplaced'")).toEqual([
      { id: 'misplaced', day_id: 'squat', name: 'My custom press', sets: 7, note: 'My cue', exercise_index: 1 },
    ])
    expect(rows('SELECT * FROM set_logs')).toEqual(logs)
    expect(rows('SELECT * FROM exercise_notes')).toEqual(notes)
    expect(rows('SELECT * FROM strength_goals')).toEqual(goals)
  })
})

describe('SQLite transaction contract', () => {
  it.each([0, -1, Number.NaN, Infinity, 2001])('rejects a custom wave max of %s without replacing the active program', async (baseMax) => {
    fixture()
    const program: GeneratedProgram = {
      name: 'Custom',
      days: [{
        name: 'Day', subtitle: '', focus: '',
        exercises: [{ name: 'Squat', key: 'squat', category: 'absolute', isWave: true, baseMax, sets: 0, reps: 0, defaultWeight: 0, note: '' }],
      }],
    }
    await expect(createProgramFromBuilder(program)).rejects.toThrow(/training max/i)
    expect(rows('SELECT id, is_active FROM programs')).toEqual([{ id: 'p', is_active: 1 }])
  })

  it.each([
    'DELETE FROM wave_config_templates',
    'UPDATE wave_config_templates SET base_max = 0',
    'DELETE FROM wave_week_set_templates',
    'UPDATE wave_week_set_templates SET percentage = 0',
    'UPDATE wave_warmup_templates SET reps = -1',
    'UPDATE wave_week_set_templates SET reps = 101',
  ])('rejects a broken wave template before activation: %s', async (damage) => {
    await seedIfNeeded()
    state.sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('original', 'Original', 1); ${damage}`)
    await expect(forkTemplate('peak-strength-v1')).rejects.toThrow(/wave|training max/i)
    expect(rows('SELECT id, is_active FROM programs')).toEqual([{ id: 'original', is_active: 1 }])
    expect(rows('SELECT * FROM days')).toEqual([])
  })

  it('adds Athletic on upgrade and forks separate movements with four initial maxes', async () => {
    fixture()
    await seedIfNeeded()
    await seedIfNeeded()
    expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id: 'p' }])
    await forkTemplate('531-athletic-v1')
    expect(rows(`SELECT exercise_key, value FROM training_maxes t JOIN exercises e ON e.id = t.exercise_id
      JOIN days d ON d.id = e.day_id ORDER BY d.day_index`)).toEqual([
      { exercise_key: 'squat', value: 280 }, { exercise_key: 'bench', value: 220 },
      { exercise_key: 'deadlift', value: 290 }, { exercise_key: 'ohp', value: 125 },
    ])
    expect(rows('SELECT * FROM wave_week_sets')).toHaveLength(48)
    expect(rows("SELECT DISTINCT id FROM exercises WHERE exercise_key IN ('leg_curl','rdl')")).toHaveLength(2)
    expect(rows("SELECT sets, reps FROM exercises WHERE exercise_key IN ('db_curl','hammer_curl')"))
      .toEqual([{ sets: 2, reps: 12 }, { sets: 2, reps: 12 }])
  })

  it('rolls back all templates on a late seed failure and retries cleanly', async () => {
    state.sqlite.exec(`CREATE TRIGGER fail_seed BEFORE INSERT ON wave_week_set_templates BEGIN SELECT RAISE(ABORT, 'injected'); END`)
    await expect(seedIfNeeded()).rejects.toThrow('injected')
    expect(rows('SELECT * FROM program_templates')).toEqual([])
    state.sqlite.exec('DROP TRIGGER fail_seed')
    await seedIfNeeded()
    const count = rows('SELECT COUNT(*) AS n FROM exercise_templates')
    await seedIfNeeded()
    expect(rows('SELECT COUNT(*) AS n FROM exercise_templates')).toEqual(count)
  })

  it('rolls back fork children and active-program changes on a late failure', async () => {
    await seedIfNeeded()
    state.sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('original', 'Original', 1);
      CREATE TRIGGER fail_fork BEFORE INSERT ON training_maxes BEGIN SELECT RAISE(ABORT, 'injected'); END`)
    await expect(forkTemplate('peak-strength-v1')).rejects.toThrow('injected')
    expect(rows('SELECT id, is_active FROM programs')).toEqual([{ id: 'original', is_active: 1 }])
    expect(rows('SELECT * FROM days')).toEqual([])
    expect(rows('SELECT * FROM wave_week_sets')).toEqual([])
    state.sqlite.exec('DROP TRIGGER fail_fork')
    const id = await forkTemplate('peak-strength-v1')
    expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id }])
    expect(rows('SELECT * FROM wave_week_sets').length).toBeGreaterThan(0)
  })

  it('rolls back custom program wave creation and preserves the old active program', async () => {
    state.sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('original', 'Original', 1);
      CREATE TRIGGER fail_custom BEFORE INSERT ON training_maxes BEGIN SELECT RAISE(ABORT, 'injected'); END`)
    const program = { name: 'Custom', days: [{ name: 'Day', subtitle: '', focus: '', exercises: [{ key: 'squat', name: 'Squat', category: 'absolute', isWave: true, baseMax: 200, note: '' }] }] } as GeneratedProgram
    await expect(createProgramFromBuilder(program)).rejects.toThrow('injected')
    expect(rows('SELECT id, is_active FROM programs')).toEqual([{ id: 'original', is_active: 1 }])
    expect(rows('SELECT * FROM exercises')).toEqual([])
    expect(rows('SELECT * FROM wave_week_sets')).toEqual([])
    state.sqlite.exec('DROP TRIGGER fail_custom')
    const id = await createProgramFromBuilder(program)
    expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id }])
    expect(rows('SELECT * FROM wave_week_sets').length).toBeGreaterThan(0)
  })

  it.each([
    { sets: 0, reps: 10, defaultWeight: 100, label: 'zero sets' },
    { sets: 51, reps: 10, defaultWeight: 100, label: '51 sets' },
    { sets: 3, reps: 0, defaultWeight: 100, label: 'zero reps' },
    { sets: 3, reps: 101, defaultWeight: 100, label: '101 reps' },
    { sets: 3, reps: 10, defaultWeight: 2001, label: 'over-max weight' },
    { sets: 3, reps: 10, defaultWeight: -1, label: 'negative weight' },
  ])('rejects a custom standard exercise with $label without activating it', async ({ sets, reps, defaultWeight }) => {
    state.sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('original', 'Original', 1)`)
    const program: GeneratedProgram = {
      name: 'Custom',
      days: [{
        name: 'Day', subtitle: 'Day 1', focus: '',
        exercises: [{ name: 'Squat', key: 'squat', category: 'absolute', isWave: false, baseMax: 0, sets, reps, defaultWeight, note: '' }],
      }],
    }
    await expect(createProgramFromBuilder(program)).rejects.toThrow(/sets|reps|weight/i)
    expect(rows('SELECT id, is_active FROM programs')).toEqual([{ id: 'original', is_active: 1 }])
    expect(rows('SELECT * FROM exercises')).toEqual([])
  })
})
