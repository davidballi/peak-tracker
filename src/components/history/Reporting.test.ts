// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useGoals } from '../../hooks/useGoals'
import { useHistory } from '../../hooks/useHistory'
import { useBodyWeight } from '../../hooks/useBodyWeight'
import { useSettingsStore } from '../../store/settingsStore'
import { DashboardView } from '../dashboard/DashboardView'
import { GoalCard } from '../goals/GoalCard'
import { GoalEditor } from '../goals/GoalEditor'
import { SetLogList } from './SetLogList'
import { StatCards } from './StatCards'
import { historyExerciseLabel, loadHistoryExercises } from '../../lib/main-lifts'

let sqlite: DatabaseSync
let host: HTMLDivElement
let root: Root
const db = {
  select: async (sql: string, args: SQLInputValue[] = []) => sqlite.prepare(sql).all(...args),
  execute: async (sql: string, args: SQLInputValue[] = []) => ({ rowsAffected: sqlite.prepare(sql).run(...args).changes }),
}
vi.mock('../../lib/db', () => ({
  getDb: async () => db,
  withTransaction: async (fn: (connection: typeof db) => Promise<unknown>) => {
    sqlite.exec('BEGIN')
    try {
      const value = await fn(db)
      sqlite.exec('COMMIT')
      return value
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  },
}))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  sqlite = new DatabaseSync(':memory:')
  for (const name of ['001_initial_schema', '003_body_weight_log', '008_archive_exercises', '014_add_block_cycle']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${name}.sql`, 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO user_settings VALUES ('unit_system', 'kg'), ('body_weight', '100');
    INSERT INTO programs (id, name) VALUES ('p', 'Program');
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d', 'p', 0, 'Day');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('a', 'd', 0, 'bench', 'Competition bench', 'absolute'),
      ('b', 'd', 1, 'custom', 'Bench Press', 'absolute'),
      ('c', 'd', 2, 'bench', 'Old bench', 'absolute');
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES
      ('done', 'p', 'd', 1, 0), ('draft', 'p', 'd', 1, 1), ('empty', 'p', 'd', 1, 2);
    INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
      ('set', 'done', 'a', 0, 200, 1, 1, '2026-06-01'),
      ('second', 'done', 'a', 1, 100, 3, 1, '2026-06-01'),
      ('unchecked', 'draft', 'a', 0, 500, 12, 0, '2026-06-03'),
      ('import', 'done', 'b', 0, 350, 1, 1, '2026-06-04'),
      ('old', 'done', 'c', 0, 275, 1, 1, '2026-05-01'),
      ('unchecked-old', 'draft', 'c', 0, 600, 1, 0, '2026-06-05');
    INSERT INTO strength_goals (id, exercise_id, goal_type, target_value, achieved_at) VALUES
      ('max', 'a', 'e1rm', 250, NULL), ('load', 'a', 'weight', 180, '2026-06-01'), ('count', 'a', 'reps', 10, NULL);
  `)
  useSettingsStore.getState().setRaw({ unit_system: 'kg', body_weight: '100' })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  sqlite.close()
  useSettingsStore.setState(useSettingsStore.getInitialState())
  vi.unstubAllGlobals()
})

async function mountHook<T>(useHook: () => T) {
  let current: T
  function Harness() {
    current = useHook()
    return null
  }
  await act(async () => root.render(createElement(Harness)))
  return () => current
}

it('counts sessions once only with completed sets and reports the keyed PR in kg with a consistent BW ratio', async () => {
  await act(async () => root.render(createElement(DashboardView, { programId: 'p', programName: 'Program', blockNum: 1, currentWeek: 0 })))
  expect(host.textContent).toContain('1Logged Sessions')
  expect(host.textContent).toContain('Bench Press90.72 kg(2.0x BW)')
})

it('keeps equal-timestamp imported and current sessions in deterministic block order', async () => {
  sqlite.exec(`
    INSERT INTO days (id, program_id, day_index, name) VALUES ('chrono-day', 'p', 2, 'Chronology Day');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('chrono', 'chrono-day', 0, 'chrono', 'Chronology', 'absolute');
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle, started_at) VALUES
      ('old-import', 'p', 'chrono-day', 18, 0, 0, '2026-06-10 10:00:00'),
      ('new-block-2', 'p', 'chrono-day', 2, 0, 0, '2026-06-10 10:00:00'),
      ('new-block-1', 'p', 'chrono-day', 1, 0, 0, '2026-06-10 10:00:00');
    INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at) VALUES
      ('chrono-18', 'old-import', 'chrono', 0, 100, 1, 1, '2026-06-10 10:00:00'),
      ('chrono-2', 'new-block-2', 'chrono', 0, 300, 1, 1, '2026-06-10 10:00:00'),
      ('chrono-1', 'new-block-1', 'chrono', 0, 200, 1, 1, '2026-06-10 10:00:00');
  `)
  const latest = await mountHook(() => useHistory('p'))
  await act(async () => latest().loadExerciseHistory('chrono'))
  const history = latest()
  expect(history.e1rmData.map(point => [point.label, point.e1rm])).toEqual([
    ['B1 W1', 200],
    ['B2 W1', 300],
    ['B18 W1', 100],
  ])
  expect(history.volumeData.map(point => point.label)).toEqual(['B1 W1', 'B2 W1', 'B18 W1'])
  expect(history.setLogHistory.map(point => point.id)).toEqual(['chrono-18', 'chrono-2', 'chrono-1'])
})

it('keeps drafts with a weight or reps and omits only empty ghost rows', async () => {
  sqlite.exec(`
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('drafts-ex', 'd', 3, 'drafts', 'Drafts', 'acc');
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, cycle) VALUES
      ('drafts', 'p', 'd', 5, 0, 0);
    INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed) VALUES
      ('weight-only', 'drafts', 'drafts-ex', 1, 185, NULL, 0),
      ('reps-only', 'drafts', 'drafts-ex', 2, NULL, 5, 0),
      ('ghost', 'drafts', 'drafts-ex', 3, NULL, NULL, 0);
  `)
  const latest = await mountHook(() => useHistory('p'))
  await act(async () => latest().loadExerciseHistory('drafts-ex'))
  expect(latest().setLogHistory.map(entry => entry.id)).toEqual(['weight-only', 'reps-only'])
  expect(latest().setLogHistory.map(entry => [entry.weight, entry.reps])).toEqual([[185, null], [null, 5]])
})

it('labels duplicate exercise names with their day without changing exercise identity', async () => {
  sqlite.exec(`
    INSERT INTO days (id, program_id, day_index, name) VALUES ('d2', 'p', 1, 'Pull Day');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category) VALUES
      ('leg-raise-1', 'd', 3, '531_ab1', 'Hanging Leg Raise', 'acc'),
      ('leg-raise-2', 'd2', 0, '531_leg_raise', 'Hanging Leg Raise', 'acc');
  `)
  const rows = await loadHistoryExercises(db as unknown as Parameters<typeof loadHistoryExercises>[0], 'p')
  const first = rows.find(row => row.id === 'leg-raise-1')!
  const second = rows.find(row => row.id === 'leg-raise-2')!
  expect(historyExerciseLabel(first, rows)).toBe('Hanging Leg Raise (Day)')
  expect(historyExerciseLabel(second, rows)).toBe('Hanging Leg Raise (Pull Day)')
  expect(first.id).not.toBe(second.id)
})

it('excludes unchecked work from max, volume and all-lift charts and converts history cards and logs to kg', async () => {
  const latest = await mountHook(() => useHistory('p'))
  await act(async () => {
    await latest().loadExerciseHistory('a')
    await latest().loadAllLiftsOverlay()
  })
  const history = latest()
  expect(history.e1rmData.map(point => point.e1rm)).toEqual([200])
  expect(history.volumeData.map(point => point.volume)).toEqual([500])
  expect(history.allLiftsData[0].data.map(point => point.e1rm)).toEqual([200])
  await act(async () => root.render(createElement('div', null,
    createElement(StatCards, { stats: history.stats! }),
    createElement(SetLogList, { entries: history.setLogHistory, onDelete: history.deleteSetLog }),
  )))
  expect(host.textContent).toContain('Best 1RM90.72kg')
  expect(host.textContent).toContain('90.72 kgx1')
  expect(host.textContent).toContain('= 90.72 kg e1RM')
  expect(host.textContent).toContain('Incomplete')
  expect(host.textContent).not.toContain('317.51 kg e1RM')
  expect(host.textContent).not.toContain(' lb')
})

it('uses only completed sets for every goal type and reopens only a changed, unmet target', async () => {
  const latest = await mountHook(() => useGoals('p'))
  const goals = latest()
  const load = () => latest().goals.find(goal => goal.id === 'load')!
  expect(Object.fromEntries(goals.goals.map(goal => [goal.id, goal.currentValue]))).toEqual({ max: 200, load: 200, count: 3 })
  await act(async () => { expect(await goals.checkAchievements()).toEqual([]) })
  await act(async () => goals.updateGoal('load', { targetValue: 195 }))
  expect(load().achievedAt).toBe('2026-06-01')
  sqlite.exec(`CREATE TRIGGER reject_date BEFORE UPDATE OF deadline ON strength_goals
    WHEN NEW.deadline = '2027-01-02' BEGIN SELECT RAISE(ABORT, 'Rejected deadline'); END`)
  await act(async () => {
    await expect(goals.updateGoal('load', { targetValue: 250, deadline: '2027-01-02' })).rejects.toThrow('Rejected deadline')
    await goals.reload()
  })
  expect(load()).toMatchObject({ targetValue: 195, achievedAt: '2026-06-01', deadline: null })
  await act(async () => goals.updateGoal('load', { targetValue: 250, deadline: '2027-01-01' }))
  expect(load()).toMatchObject({ achievedAt: null, progress: 80, deadline: '2027-01-01' })
})

it('keeps the original pounds on a deadline-only edit and stores new metric targets in pounds', async () => {
  const goal = {
    id: 'load', exerciseId: 'a', exerciseName: 'Bench', goalType: 'weight' as const,
    targetValue: 180, currentValue: 200, progress: 100, deadline: null, achievedAt: '2026-06-01', createdAt: '2026-05-01',
  }
  const onUpdate = vi.fn()
  await act(async () => root.render(createElement('div', null,
    createElement(GoalCard, { goal, onEdit: vi.fn(), onDelete: vi.fn() }),
    createElement(GoalEditor, { programId: 'p', editingGoal: goal, onSave: vi.fn(), onUpdate, onClose: vi.fn() }),
  )))
  expect(host.textContent).toContain('90.72 / 81.65 kg')
  const input = host.querySelector<HTMLInputElement>('input[type=text]')!
  expect(input.value).toBe('81.65')
  const update = [...host.querySelectorAll('button')].find(button => button.textContent === 'Update')!
  await act(async () => update.click())
  expect(onUpdate).toHaveBeenCalledWith('load', { targetValue: 180, deadline: null })
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '100')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => update.click())
  expect(onUpdate.mock.calls.at(-1)![1].targetValue).toBeCloseTo(220.46226, 4)
})

it('rolls back a replaced daily measurement if saving its canonical setting fails', async () => {
  const latest = await mountHook(useBodyWeight)
  const body = latest()
  await act(async () => body.logWeight(80, 'kg'))
  const initial = useSettingsStore.getState().raw.body_weight
  sqlite.exec(`CREATE TRIGGER reject_weight BEFORE INSERT ON user_settings
    WHEN NEW.key = 'body_weight' BEGIN SELECT RAISE(ABORT, 'Rejected weight'); END`)
  await act(async () => { await expect(body.logWeight(85, 'kg')).rejects.toThrow('Rejected weight') })
  expect(await db.select('SELECT weight, unit FROM body_weight_log')).toEqual([{ weight: 80, unit: 'kg' }])
  expect(useSettingsStore.getState().raw.body_weight).toBe(initial)
})
