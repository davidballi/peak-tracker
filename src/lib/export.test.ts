/// <reference types="node" />
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCsvString, buildJsonBackup, shareFile } from './export'

let sqlite: DatabaseSync
const db = {
  select: async (sql: string, params: SQLInputValue[] = []) => sqlite.prepare(sql).all(...params),
}
vi.mock('./db', () => ({
  getDb: async () => db,
  withTransaction: async (fn: (tx: typeof db) => Promise<unknown>) => {
    sqlite.exec('BEGIN')
    try {
      return await fn(db)
    } finally {
      sqlite.exec('ROLLBACK')
    }
  },
}))
const isTauri = vi.fn(() => true)
const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => isTauri(), invoke: (...args: unknown[]) => invoke(...args) }))

afterEach(() => {
  sqlite.close()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:')
  for (const name of ['001_initial_schema', '002_security_hardening', '003_body_weight_log', '008_archive_exercises', '014_add_block_cycle', '018_workout_layout']) {
    sqlite.exec(readFileSync(new URL(`../../src-tauri/migrations/${name}.sql`, import.meta.url), 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO programs (id, name, is_active, cycle) VALUES ('p', 'Custom program', 1, 2), ('other', 'Other', 0, 0);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p', 0, 'Day A'), ('d2', 'other', 0, 'Day B');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, archived_at) VALUES
      ('e', 'd', 0, 'bench', 'Bench, Press', 'absolute', '2026-02-01'), ('e2', 'd2', 0, 'squat', 'Squat', 'absolute', NULL);
    INSERT INTO wave_configs VALUES ('c', 'e', 135), ('c2', 'e2', 200);
    INSERT INTO wave_warmups VALUES ('wu', 'c', 0, 5, 0.5), ('wu2', 'c2', 0, 5, 0.6);
    INSERT INTO wave_weeks VALUES ('ww', 'c', 0, 'Week 1'), ('ww2', 'c2', 0, 'Week 1');
    INSERT INTO wave_week_sets VALUES ('ws', 'ww', 0, 3, 0.8, 1), ('ws2', 'ww2', 0, 5, 0.7, 0);
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle, started_at, athletic_warmups) VALUES
      ('w', 'p', 'd', 1, 0, 2, '2026-02-01 10:00:00', 2), ('w2', 'other', 'd2', 1, 0, 0, '2026-01-06', NULL),
      ('old', 'p', 'd', 42, 1, 1, '2026-01-05 10:00:00', 3);
    INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
      ('s', 'w', 'e', 0, 100, 5, 1, '2026-02-01 10:00:00'), ('s2', 'w2', 'e2', 0, 200, 2, 1, '2026-01-06'),
      ('s3', 'old', 'e', 0, 225, 5, 1, '2026-01-05 10:00:00'), ('s4', 'old', 'e', 1, 200, NULL, 0, '2026-01-05 10:01:00');
    INSERT INTO exercise_notes (id, exercise_id, workout_log_id, note) VALUES
      ('n', NULL, 'w', 'Workout note'), ('n2', 'e', 'w', 'Exercise note'), ('n3', 'e', NULL, 'Standalone'),
      ('n4', NULL, 'w2', 'Other workout'), ('n5', 'e2', NULL, 'Other exercise');
    INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('tm', 'e', 125, 1), ('other-tm', 'e2', 210, 1);
    INSERT INTO strength_goals (id, exercise_id, target_value) VALUES ('g', 'e', 145), ('g2', 'e2', 225);
    INSERT INTO user_settings VALUES ('unit_system', 'kg');
    INSERT INTO body_weight_log VALUES ('bw', 80, 'kg', '2026-01-01');
  `)
})

describe('JSON backup', () => {
  it('keeps resolvable workout IDs, layout, unfinished sets and original body weight units', async () => {
    const backup = JSON.parse(await buildJsonBackup('p'))
    expect(backup).toMatchObject({
      weightUnit: 'lb',
      program: { id: 'p', name: 'Custom program', cycle: 2 },
      days: [{ id: 'd', name: 'Day A' }],
      exercises: [{ id: 'e', name: 'Bench, Press', archived_at: '2026-02-01' }],
      workouts: [
        { id: 'old', day_id: 'd', athletic_warmups: 3, sets: [{ id: 's3' }, { id: 's4', reps: null, is_completed: 0 }] },
        { id: 'w', day_id: 'd', athletic_warmups: 2, sets: [{ id: 's', exercise_id: 'e', weight: 100 }] },
      ],
      trainingMaxes: [{ id: 'tm', exercise_id: 'e', value: 125 }],
      goals: [{ id: 'g', exercise_id: 'e', target_value: 145, achieved_at: '2026-01-05 10:00:00' }],
      settings: { unit_system: 'kg' },
      bodyWeight: [{ id: 'bw', weight: 80, unit: 'kg', logged_at: '2026-01-01' }],
    })
  })

  it('reflects deleted evidence without writing to goals when exporting', async () => {
    sqlite.exec(`UPDATE strength_goals SET achieved_at = '2026-01-05' WHERE id = 'g';
                 DELETE FROM set_logs WHERE id = 's3'`)
    const backup = JSON.parse(await buildJsonBackup('p'))
    expect(backup.goals).toMatchObject([{ id: 'g', achieved_at: null }])
    expect(sqlite.prepare(`SELECT achieved_at FROM strength_goals WHERE id = 'g'`).get())
      .toMatchObject({ achieved_at: '2026-01-05' })
  })

  it('includes workout and exercise notes and only this program’s linked wave tables', async () => {
    const backup = JSON.parse(await buildJsonBackup('p'))
    expect(backup.notes).toMatchObject([
      { exercise_id: null, workout_log_id: 'w', note: 'Workout note' },
      { exercise_id: 'e', workout_log_id: 'w', note: 'Exercise note' },
      { exercise_id: 'e', workout_log_id: null, note: 'Standalone' },
    ])
    expect(backup).toMatchObject({
      waveConfigs: [{ id: 'c', exercise_id: 'e', base_max: 135 }],
      waveWarmups: [{ wave_config_id: 'c', reps: 5, percentage: 0.5 }],
      waveWeeks: [{ id: 'ww', wave_config_id: 'c', label: 'Week 1' }],
      waveWeekSets: [{ wave_week_id: 'ww', percentage: 0.8, is_backoff: 1 }],
    })
  })

  it('keeps a consistent snapshot while another connection edits the program and days together', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-export-'))
    const path = join(dir, 'snapshot.db')
    sqlite.prepare('VACUUM INTO ?').run(path)
    sqlite.close()
    sqlite = new DatabaseSync(path)
    sqlite.exec('PRAGMA journal_mode = WAL')
    const writer = new DatabaseSync(path)
    const select = db.select
    const read = vi.spyOn(db, 'select').mockImplementationOnce(async (...args) => {
      const rows = await select(...args)
      writer.exec(`BEGIN; UPDATE programs SET name = 'New program'; UPDATE days SET name = 'New day'; COMMIT`)
      return rows
    })
    try {
      const backup = JSON.parse(await buildJsonBackup('p'))
      expect(backup.program.name).toBe('Custom program')
      expect(backup.days[0].name).toBe('Day A')
      expect(sqlite.prepare("SELECT name FROM days WHERE id = 'd'").get()).toEqual({ name: 'New day' })
    } finally {
      read.mockRestore()
      writer.close()
      sqlite.close()
      sqlite = new DatabaseSync(':memory:')
      rmSync(dir, { recursive: true })
    }
  })

  it('rejects missing programs and failed reads instead of sharing partial backups', async () => {
    await expect(buildJsonBackup('missing')).rejects.toThrow('Program not found')
    sqlite.exec('DROP TABLE wave_week_sets')
    await expect(buildJsonBackup('p')).rejects.toThrow('no such table')
  })
})

it('exports only completed sets chronologically with cycles, escaped names and e1RM in lb', async () => {
  expect((await buildCsvString('p')).split('\n')).toEqual([
    'date,block,week,cycle,day,exercise,set,weight_lb,reps,e1rm_lb',
    '2026-01-05,42,2,1,Day A,"Bench, Press",1,225,5,263',
    '2026-02-01,1,1,2,Day A,"Bench, Press",1,100,5,117',
  ])
})

it('downloads the original file on web when file sharing is unavailable', async () => {
  isTauri.mockReturnValueOnce(false)
  vi.stubGlobal('navigator', { canShare: () => false, share: vi.fn() })
  const save = vi.fn()
  class Anchor {
    href = ''
    get download() { return this.name }
    set download(name: string) { this.name = name }
    name = ''
    click() { save(this.download, this.href) }
  }
  vi.stubGlobal('HTMLAnchorElement', Anchor)
  vi.stubGlobal('document', { createElement: () => new Anchor() })
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.useFakeTimers()
  try {
    await shareFile('bench,125', 'history.csv', 'text/csv')
    expect(save).toHaveBeenCalledWith('history.csv', 'blob:export')
    expect(await (createUrl.mock.calls[0][0] as File).text()).toBe('bench,125')
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:export')
  } finally {
    vi.useRealTimers()
    createUrl.mockRestore()
    revoke.mockRestore()
  }
})

describe('native file sharing', () => {
  it('sends the file to UIKit without relying on browser support and surfaces failures', async () => {
    invoke.mockRejectedValueOnce('No active window')
    await expect(shareFile('data', 'data.csv', 'text/csv')).rejects.toBe('No active window')
    expect(invoke).toHaveBeenCalledWith('share_export', { content: 'data', filename: 'data.csv' })
  })

  it('offers the Web Share API on a desktop host without UIKit', async () => {
    invoke.mockResolvedValueOnce(false)
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, canShare: () => true })
    await shareFile('data', 'data.csv', 'text/csv')
    expect(share.mock.calls[0][0].files[0].name).toBe('data.csv')
  })

  it('only ignores a cancelled browser share sheet, not permission errors', async () => {
    isTauri.mockReturnValueOnce(false).mockReturnValueOnce(false)
    const share = vi.fn().mockRejectedValueOnce(new DOMException('Dismissed', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('Access denied', 'NotAllowedError'))
    vi.stubGlobal('navigator', { share, canShare: () => true })
    await expect(shareFile('data', 'data.csv', 'text/csv')).resolves.toBeUndefined()
    await expect(shareFile('data', 'data.csv', 'text/csv')).rejects.toThrow('Access denied')
  })
})
