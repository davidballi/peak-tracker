// @vitest-environment jsdom
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from './App'
import { resetWorkoutSessionCache } from './hooks/useWorkoutLog'

const sqlite = new DatabaseSync(':memory:')
const db = {
  select: async (sql: string, args: string[] = []) => sqlite.prepare(sql).all(...args),
  execute: async (sql: string, args: string[] = []) => sqlite.prepare(sql).run(...args),
}
vi.mock('./lib/db', () => ({
  getDb: async () => db,
  withWriteLock: (fn: () => Promise<unknown>) => fn(),
  withTransaction: (fn: (connection: typeof db) => Promise<unknown>) => fn(db),
}))

it('switches from an existing program to Athletic and saves a home session against the new program', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  for (const file of ['001_initial_schema', '002_security_hardening', '003_body_weight_log', '008_archive_exercises', '014_add_block_cycle', '018_workout_layout']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${file}.sql`, 'utf8'))
  }
  sqlite.exec(`INSERT INTO programs (id, name, is_active) VALUES ('old', 'Original', 1);
    INSERT INTO days (id, program_id, name, day_index) VALUES ('old-day', 'old', 'Old day', 0)`)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const click = async (text: string) => {
    const btn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === text)
    if (!btn) throw new Error(`Missing ${text}: ${host.textContent?.slice(0, 300)}`)
    await act(async () => btn.click())
  }
  try {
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
  } finally {
    await act(async () => root.unmount())
    await resetWorkoutSessionCache()
    sqlite.close()
    host.remove()
  }
})
