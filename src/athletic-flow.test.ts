// @vitest-environment jsdom
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { useAppStore } from './store/appStore'
import { useSettingsStore } from './store/settingsStore'
import { resetWorkoutSessionCache } from './hooks/useWorkoutLog'

let sqlite: DatabaseSync
let host: HTMLElement
let root: Root
const db = {
  select: async (sql: string, args: string[] = []) => sqlite.prepare(sql).all(...args),
  execute: async (sql: string, args: string[] = []) => sqlite.prepare(sql).run(...args),
}
vi.mock('./lib/db', () => ({
  getDb: async () => db,
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
  withTransaction: async (fn: (connection: typeof db) => Promise<unknown>) => {
    sqlite.exec('BEGIN')
    try {
      const result = await fn(db)
      sqlite.exec('COMMIT')
      return result
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  },
}))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const file of ['001_initial_schema', '002_security_hardening', '003_body_weight_log', '008_archive_exercises', '014_add_block_cycle', '018_workout_layout']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${file}.sql`, 'utf8'))
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await resetWorkoutSessionCache()
  sqlite.close()
  host.remove()
  useSettingsStore.setState(useSettingsStore.getInitialState())
  useAppStore.setState(useAppStore.getInitialState())
  vi.unstubAllGlobals()
})

async function click(text: string, scope: ParentNode = host) {
  const btn = Array.from(scope.querySelectorAll('button')).find(b =>
    b.textContent?.trim() === text || b.getAttribute('aria-label') === text)
  if (!btn) throw new Error(`Missing ${text}: ${document.body.textContent?.slice(0, 300)}`)
  await act(async () => btn.click())
}

async function startWave() {
  const wave = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Wave Periodization'))!
  await act(async () => wave.click())
  expect(host.querySelector('[aria-label="Settings"]')).toBeTruthy()
}

it('retries initialization and lets a user explicitly reset after a persistent workout write failure', async () => {
  sqlite.exec(`CREATE TRIGGER offline BEFORE INSERT ON program_templates BEGIN SELECT RAISE(ABORT, 'Unavailable'); END`)
  await act(async () => root.render(createElement(App)))
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Unavailable')
  sqlite.exec('DROP TRIGGER offline')
  await click('Retry')
  await startWave()
  sqlite.exec(`CREATE TRIGGER full BEFORE INSERT ON set_logs BEGIN SELECT RAISE(ABORT, 'Disk full'); END`)
  await click('✓')
  expect(host.textContent).toContain('Disk full')
  await click('Settings')
  await click('Reset All Data')
  expect(await db.select('SELECT is_active FROM programs')).toEqual([{ is_active: 1 }])
  await click('Reset Everything', document)
  expect(host.textContent).toContain('Build Your Program')
  expect(await db.select('SELECT id FROM programs')).toEqual([])
  expect(await db.select('SELECT id FROM workout_logs')).toEqual([])
})

it.each([['lb', '225', 225], ['kg', '100', 100 / 0.45359237]] as const)(
  'appends a manual %s max and only rolls back a new block after confirmation',
  async (unit, input, pounds) => {
    sqlite.prepare('INSERT OR REPLACE INTO user_settings VALUES (?, ?)').run('unit_system', unit)
    await act(async () => root.render(createElement(App)))
    await startWave()
    await click('Wk1 (5s) · Block 1')
    const edit = host.querySelector<HTMLButtonElement>('[aria-label^="Edit "][aria-label*="training max"]')!
    await act(async () => edit.click())
    const field = host.querySelector<HTMLInputElement>(`[aria-label="Training max in ${unit}"]`)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, input)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('Done')
    const [manual] = await db.select("SELECT value FROM training_maxes WHERE source = 'manual' ORDER BY rowid DESC")
    expect(manual.value).toBeCloseTo(pounds, 6)
    await click('DL')
    await click('Wk4 (deload) · Block 1')
    await click('Start New Block →')
    await click('Start New Block', document)
    await click('Wk1 (5s) · Block 2')
    await click('← Back to Block 1')
    await click('Cancel', document)
    expect(await db.select('SELECT block_num, cycle FROM programs')).toEqual([{ block_num: 2, cycle: 0 }])
    await click('← Back to Block 1')
    await click('Go Back', document)
    expect(await db.select('SELECT block_num, cycle FROM programs')).toEqual([{ block_num: 1, cycle: 1 }])
    expect(host.textContent).toContain(`TM: ${input} ${unit}`)
  },
)

it('switches from an existing program to Athletic and saves a home session against the new program', async () => {
    sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('old', 'Original', 1);
      INSERT INTO days (id, program_id, name, day_index) VALUES ('old-day', 'old', 'Old day', 0)`)
    await act(async () => root.render(createElement(App)))
    await click('Programs')
    await click('Programs & Templates')
    const template = Array.from(host.querySelectorAll('button')).find(b =>
      b.textContent === 'Fork' && b.parentElement?.textContent?.includes('5/3/1 Athletic'))
    expect(template).toBeDefined()
    await act(async () => template!.click())
    expect(host.textContent).toContain('Squat Day')
    const stepUpBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Step-Up')
    expect(stepUpBtn?.getAttribute('aria-pressed')).toBe('true')
    await click('Romanian Deadlift')
    await click('Skip')
    const inputs = host.querySelectorAll<HTMLInputElement>('input')
    expect(inputs[0].value).toBe('95')
    expect(inputs[2].value).toBe('135')
    expect(inputs[8].value).toBe('240')
    const checks = Array.from(host.querySelectorAll('button')).filter(b => b.textContent?.trim() === '✓')
    sqlite.exec("UPDATE workout_logs SET started_at = '2001-01-01 00:00:00'")
    await act(async () => checks[7].click())
    expect(await db.select(`SELECT e.exercise_key, sl.reps, p.source_template_id FROM set_logs sl
      JOIN exercises e ON e.id = sl.exercise_id JOIN workout_logs w ON w.id = sl.workout_log_id
      JOIN programs p ON p.id = w.program_id`))
      .toEqual([{ exercise_key: 'rdl', reps: 8, source_template_id: '531-athletic-v1' }])
    expect(await db.select("SELECT is_active FROM programs WHERE id = 'old'")).toEqual([{ is_active: 0 }])
    expect(await db.select('SELECT athletic_warmups, started_at > ? AS trained FROM workout_logs WHERE program_id != ?', ['2001-01-01 00:00:00', 'old']))
      .toEqual([{ athletic_warmups: 2, trained: 1 }])
    await click('Programs')
    await click('Programs & Templates')
    await click('Resume')
    expect(host.textContent).toContain('Old day')
    await click('Programs')
    await click('Programs & Templates')
    await click('Resume')
    expect(host.textContent).toContain('Squat Day')
    const rdl = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Romanian Deadlift')
    expect(rdl?.getAttribute('aria-pressed')).toBe('true')
    expect(await db.select('SELECT is_completed FROM set_logs')).toEqual([{ is_completed: 1 }])
})
