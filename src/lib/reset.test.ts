/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resetAllData } from './reset'

let sqlite: DatabaseSync
const keys = ['forge:timer:a', 'forge:timer:b', 'forge:choices:a', 'other:timer:b', 'forge:unrelated']
let storage: Set<string>
const db = { execute: async (sql: string) => sqlite.prepare(sql).run() }
vi.mock('./db', () => ({
  withTransaction: async (fn: (tx: typeof db) => Promise<void>) => {
    sqlite.exec('BEGIN')
    try {
      await fn(db)
      sqlite.exec('COMMIT')
    } catch (err) {
      sqlite.exec('ROLLBACK')
      throw err
    }
  },
}))

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const name of ['001_initial_schema', '002_security_hardening', '003_body_weight_log']) {
    sqlite.exec(readFileSync(new URL(`../../src-tauri/migrations/${name}.sql`, import.meta.url), 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO program_templates (id, name) VALUES ('template', 'Seed');
    INSERT INTO exercise_templates (id, template_id, day_index, exercise_index, exercise_key, name, category)
      VALUES ('exercise', 'template', 0, 0, 'bench', 'Bench', 'absolute');
    INSERT INTO programs (id, name, source_template_id, is_active) VALUES ('p', 'Active', 'template', 1), ('p2', 'Custom', NULL, 0);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p2', 0, 'Day A');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES ('e', 'd', 0, 'bench', 'Bench', 'absolute');
    INSERT INTO wave_configs VALUES ('c', 'e', 135);
    INSERT INTO wave_warmups VALUES ('wu', 'c', 0, 5, 0.5);
    INSERT INTO wave_weeks VALUES ('ww', 'c', 0, 'Week 1');
    INSERT INTO wave_week_sets VALUES ('ws', 'ww', 0, 3, 0.8, 1);
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES ('w', 'p2', 'd', 1, 0);
    INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index) VALUES ('s', 'w', 'e', 0);
    INSERT INTO exercise_notes (id, exercise_id, workout_log_id, note) VALUES ('n', NULL, 'w', 'Note'), ('n2', NULL, NULL, 'Unlinked');
    INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('tm', 'e', 125, 1);
    INSERT INTO strength_goals (id, exercise_id, target_value) VALUES ('g', 'e', 145);
    INSERT INTO user_settings VALUES ('unit_system', 'kg');
    INSERT INTO body_weight_log VALUES ('bw', 80, 'kg', '2026-01-01');
  `)
  storage = new Set(keys)
  vi.stubGlobal('localStorage', {
    get length() { return storage.size },
    key: (i: number) => [...storage][i] ?? null,
    removeItem: (key: string) => storage.delete(key),
  })
})

afterEach(() => {
  sqlite.close()
  vi.unstubAllGlobals()
})

function userRows() {
  return sqlite.prepare(`
    SELECT id FROM programs UNION ALL SELECT id FROM days UNION ALL SELECT id FROM exercises
    UNION ALL SELECT id FROM wave_configs UNION ALL SELECT id FROM wave_warmups
    UNION ALL SELECT id FROM wave_weeks UNION ALL SELECT id FROM wave_week_sets
    UNION ALL SELECT id FROM workout_logs UNION ALL SELECT id FROM set_logs
    UNION ALL SELECT id FROM exercise_notes UNION ALL SELECT id FROM training_maxes
    UNION ALL SELECT id FROM strength_goals UNION ALL SELECT id FROM body_weight_log
    UNION ALL SELECT key FROM user_settings
  `).all()
}

it('clears active and inactive programs, history and preferences but keeps seeded templates and unrelated storage', async () => {
  await resetAllData()
  expect(userRows()).toEqual([])
  expect(sqlite.prepare('SELECT id FROM program_templates UNION ALL SELECT id FROM exercise_templates').all())
    .toEqual([{ id: 'template' }, { id: 'exercise' }])
  expect([...storage].sort()).toEqual(['forge:unrelated', 'other:timer:b'])
})

it('still resets persisted data when the WebView denies access to local storage', async () => {
  vi.stubGlobal('localStorage', {
    get length() { throw new DOMException('Storage disabled', 'SecurityError') },
  })
  await resetAllData()
  expect(userRows()).toEqual([])
})

it('restores every row and retains local timers and choices if the transaction cannot commit', async () => {
  sqlite.exec(`
    CREATE TABLE pending (program_id TEXT REFERENCES programs(id) DEFERRABLE INITIALLY DEFERRED);
    INSERT INTO pending VALUES ('p');
  `)
  const rows = userRows()
  await expect(resetAllData()).rejects.toThrow(/foreign key/i)
  expect(userRows()).toEqual(rows)
  expect([...storage]).toEqual(keys)
})
