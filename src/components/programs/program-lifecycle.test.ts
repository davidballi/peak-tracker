// @vitest-environment jsdom
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useProgram } from '../../hooks/useProgram'
import { insertDefaultWaveConfig } from '../../lib/wave-defaults'
import type Database from '@tauri-apps/plugin-sql'
import { useAppStore } from '../../store/appStore'
import { useSettingsStore } from '../../store/settingsStore'
import { ProgramBrowser } from './ProgramBrowser'
import { ProgramBuilder } from './ProgramBuilder'
import { WorkoutBuilder } from '../builder/WorkoutBuilder'
import { ReviewStep } from '../builder/ReviewStep'
import type { GeneratedProgram } from '../../lib/program-generator'

let sqlite: DatabaseSync
let host: HTMLElement
let root: Root
const db = {
  select: async (sql: string, args: string[] = []) => sqlite.prepare(sql).all(...args),
  execute: async (sql: string, args: string[] = []) => sqlite.prepare(sql).run(...args),
}
vi.mock('../../lib/db', () => ({
  getDb: async () => db,
  withWriteLock: async (fn: () => Promise<unknown>) => fn(),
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
  for (const file of ['001_initial_schema', '002_security_hardening', '008_archive_exercises', '014_add_block_cycle']) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${file}.sql`, 'utf8'))
  }
  sqlite.exec(`
    INSERT INTO programs (id, name, block_num, current_day, is_active) VALUES ('p', 'Current', 4, 2, 1);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('a','p',0,'A'), ('b','p',1,'B'), ('c','p',2,'C');
    INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, reps, default_weight)
      VALUES ('row','a',0,'row','Row','acc',3,10,65.123);
    INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index) VALUES ('preview','p','a',4,0);
  `)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  sqlite.close()
  useSettingsStore.setState(useSettingsStore.getInitialState())
  useAppStore.setState(useAppStore.getInitialState())
  vi.unstubAllGlobals()
})

function rows(sql: string) { return sqlite.prepare(sql).all() }
async function click(label: string, container: ParentNode = document) {
  const button = [...container.querySelectorAll('button')].find((item) =>
    item.getAttribute('aria-label') === label || item.textContent?.trim() === label)
  if (!button) throw new Error(`Missing ${label}: ${document.body.textContent}`)
  await act(async () => button.click())
}
function input(id: string) { return host.querySelector<HTMLInputElement>(`#${id}`)! }
function enter(id: string, text: string) {
  act(() => {
    const field = input(id)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function edit(key = 'edit') {
  await act(async () => root.render(createElement(ProgramBuilder, {
    key, programId: 'p', onChanged: async () => {}, onCreateNew: vi.fn(), onBrowseTemplates: vi.fn(),
  })))
}

it('resumes a previous program only after commit, keeping both programs and progress', async () => {
  useAppStore.setState({ activeProgramId: 'p', currentView: 'programs' })
  sqlite.exec(`INSERT INTO programs (id, name, block_num, current_week) VALUES ('old', 'Previous', 3, 1);
    INSERT INTO days (id, program_id, day_index, name) VALUES ('old-day','old',0,'Old day');
    CREATE TRIGGER fail_switch BEFORE UPDATE ON programs WHEN NEW.id = 'old' AND NEW.is_active = 1
    BEGIN SELECT RAISE(ABORT, 'Switch failed'); END`)
  await act(async () => root.render(createElement(ProgramBrowser, { onBack: vi.fn() })))
  expect(host.textContent).toContain('Previous')
  await click('Resume')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Switch failed')
  expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id: 'p' }])
  expect(useAppStore.getState().activeProgramId).toBe('p')
  sqlite.exec('DROP TRIGGER fail_switch')
  await click('Resume')
  expect(rows('SELECT id, block_num, current_week, is_active FROM programs ORDER BY id')).toEqual([
    { id: 'old', block_num: 3, current_week: 1, is_active: 1 },
    { id: 'p', block_num: 4, current_week: 0, is_active: 0 },
  ])
  expect(useAppStore.getState()).toMatchObject({ activeProgramId: 'old', currentView: 'workout' })
})

it('keeps the active program if the selected program no longer exists', async () => {
  sqlite.exec("INSERT INTO programs (id, name) VALUES ('old', 'Old')")
  await act(async () => root.render(createElement(ProgramBrowser, { onBack: vi.fn() })))
  sqlite.exec("DELETE FROM programs WHERE id = 'old'")
  await click('Resume')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('no longer available')
  expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id: 'p' }])
})

it('moves the workout pointer with its day and deletes only empty previews', async () => {
  await edit()
  await click('B')
  await click('Move day later')
  expect(rows('SELECT current_day FROM programs')).toEqual([{ current_day: 1 }])
  await click('A')
  await click('Delete')
  await click('Delete Day')
  expect(rows('SELECT id, day_index FROM days ORDER BY day_index')).toEqual([{ id: 'c', day_index: 0 }, { id: 'b', day_index: 1 }])
  expect(rows('SELECT current_day FROM programs')).toEqual([{ current_day: 0 }])
  expect(rows('SELECT id FROM workout_logs')).toEqual([])
})

it('rolls back preview removal and renumbering if updating the workout pointer fails', async () => {
  sqlite.exec(`CREATE TRIGGER fail_pointer BEFORE UPDATE OF current_day ON programs BEGIN SELECT RAISE(ABORT, 'Day save failed'); END`)
  await edit()
  await click('Delete')
  await click('Delete Day')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Day save failed')
  expect(rows('SELECT id FROM workout_logs')).toEqual([{ id: 'preview' }])
  expect(rows('SELECT id, day_index FROM days ORDER BY day_index')).toEqual([
    { id: 'a', day_index: 0 }, { id: 'b', day_index: 1 }, { id: 'c', day_index: 2 },
  ])
  expect(rows('SELECT current_day FROM programs')).toEqual([{ current_day: 2 }])
})

it('keeps archived exercises and their logs protected when editing a day', async () => {
  sqlite.exec("INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight) VALUES ('set','preview','row',0,100)")
  await edit()
  await click('Remove Row')
  await click('Remove')
  expect(host.textContent).toContain('ARCHIVED')
  await click('Delete')
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/cannot delete/i)
  await click('Restore')
  expect(rows(`SELECT e.name, e.archived_at, s.weight FROM exercises e JOIN set_logs s ON s.exercise_id = e.id`))
    .toEqual([{ name: 'Row', archived_at: null, weight: 100 }])
})

it('selects the preceding workout when deleting the last selected day', async () => {
  await edit()
  await click('C')
  await click('Delete')
  await click('Delete Day')
  expect(rows('SELECT current_day FROM programs')).toEqual([{ current_day: 1 }])
})

it.each([
  "INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight) VALUES ('s','preview','row',0,25)",
  "INSERT INTO exercise_notes (id, workout_log_id, note) VALUES ('n','preview','Session')",
  "INSERT INTO exercise_notes (id, exercise_id, note) VALUES ('n','row','Cue')",
  "INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('tm','row',225,1)",
  "INSERT INTO strength_goals (id, exercise_id, target_value) VALUES ('g','row',100)",
])('blocks day deletion with dependent data: %s', async (history) => {
  sqlite.exec(history)
  await edit()
  await click('Delete')
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/cannot delete/i)
  expect(document.querySelector('dialog')).toBeNull()
  expect(rows('SELECT id FROM workout_logs')).toEqual([{ id: 'preview' }])
})

it('rechecks for notes saved while the confirmation is open', async () => {
  await edit()
  await click('Delete')
  sqlite.exec("INSERT INTO exercise_notes (id, workout_log_id, note) VALUES ('n','preview','Keep')")
  await click('Delete Day')
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/cannot delete/i)
  expect(rows('SELECT note FROM exercise_notes')).toEqual([{ note: 'Keep' }])
  expect(rows('SELECT id FROM workout_logs')).toEqual([{ id: 'preview' }])
})

it.each([[10, 'c', 2], [-1, 'a', 0]])('repairs stored workout index %s on load', async (invalid, id, index) => {
  sqlite.prepare('UPDATE programs SET current_day = ?').run(invalid)
  function Workout() {
    const { program } = useProgram('p')
    return program?.days[program.currentDay]?.id ?? ''
  }
  await act(async () => root.render(createElement(Workout)))
  expect(host.textContent).toBe(id)
  expect(rows('SELECT current_day FROM programs')).toEqual([{ current_day: index }])
})

it('bounds oversized saved workouts without overwriting the prescription', async () => {
  sqlite.exec('UPDATE exercises SET sets = 30000')
  function Workout() {
    return useProgram('p').program?.days[0].exercises[0].sets ?? null
  }
  await act(async () => root.render(createElement(Workout)))
  expect(host.textContent).toBe('50')
  expect(rows('SELECT sets FROM exercises')).toEqual([{ sets: 30000 }])
})

it.each(['p', 'missing'])('ignores a late result from program %s after switching', async (id) => {
  sqlite.exec(`INSERT INTO programs (id, name) VALUES ('new', 'Next')`)
  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  const select = db.select
  const spy = vi.spyOn(db, 'select').mockImplementationOnce(async (...args) => {
    await paused
    return select(...args)
  })
  function View({ programId }: { programId: string }) {
    const { program, error } = useProgram(programId)
    return error ?? program?.name ?? 'Loading'
  }
  try {
    await act(async () => root.render(createElement(View, { programId: id })))
    await act(async () => root.render(createElement(View, { programId: 'new' })))
    expect(host.textContent).toBe('Next')
    await act(async () => resume())
    expect(host.textContent).toBe('Next')
  } finally {
    spy.mockRestore()
  }
})

it('surfaces a missing program instead of loading forever', async () => {
  function MissingProgram() {
    const { loading, error } = useProgram('missing')
    return loading ? 'Loading' : error
  }
  await act(async () => root.render(createElement(MissingProgram)))
  expect(host.textContent).toContain('Program not found')
})

it('retains the lift identity and exact lb value on a metric review edit to one of two days', async () => {
  useSettingsStore.getState().setRaw({ unit_system: 'kg' })
  const lift = { name: 'Bench Press', category: 'absolute' as const, key: 'bench', defaultWeight: 135.125, sets: 5, reps: 5, note: '', isWave: false, baseMax: 0 }
  const program: GeneratedProgram = {
    name: 'Review',
    days: ['First', 'Second'].map((name) => ({ name, subtitle: name, focus: '', exercises: [{ ...lift }] })),
  }
  const onUpdate = vi.fn()
  await act(async () => root.render(createElement(ReviewStep, { program, onUpdate, onConfirm: vi.fn() })))
  await click('Second')
  const title = [...host.querySelectorAll('span')].find((item) => item.textContent === 'Bench Press')!
  act(() => title.click())
  expect(input('exercise-weight').value).toBe('61.29')
  enter('exercise-name', 'Competition Bench')
  enter('exercise-weight', '-20')
  await click('Save Changes')
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/weight/i)
  expect(onUpdate).not.toHaveBeenCalled()
  enter('exercise-weight', '61.29')
  await click('Save Changes')
  const saved: GeneratedProgram = onUpdate.mock.calls[0][0]
  expect(saved.days[0].exercises).toEqual([lift])
  expect(saved.days[1].exercises).toEqual([{ ...lift, name: 'Competition Bench' }])
})

it('keeps the exercise visible if renumbering fails during workout archiving', async () => {
  sqlite.exec(`INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category)
      VALUES ('curl','a',1,'curl','Curl','acc');
    CREATE TRIGGER fail_archive BEFORE UPDATE OF exercise_index ON exercises BEGIN SELECT RAISE(ABORT, 'Order failed'); END`)
  function Workout() {
    const { program, archiveExercise } = useProgram('p')
    if (!program) return null
    return createElement('button', {
      onClick: () => archiveExercise('row', 'a').catch((cause) => {
        if (cause.message !== 'Order failed') throw cause
      }),
    }, program.days[0].exercises.map((ex) => ex.name).join(', '))
  }
  await act(async () => root.render(createElement(Workout)))
  await click('Row, Curl')
  expect(rows('SELECT name FROM exercises WHERE archived_at IS NULL ORDER BY exercise_index')).toEqual([{ name: 'Row' }, { name: 'Curl' }])
  sqlite.exec('DROP TRIGGER fail_archive')
  await click('Row, Curl')
  expect(host.textContent).toBe('Curl')
  expect(rows('SELECT name, exercise_index FROM exercises WHERE archived_at IS NULL')).toEqual([{ name: 'Curl', exercise_index: 0 }])
})

it('keeps metric wave edits through a failed wizard save and loads a usable workout after retry', async () => {
  useSettingsStore.getState().setRaw({ unit_system: 'kg' })
  const onComplete = vi.fn()
  await act(async () => root.render(createElement(WorkoutBuilder, { onComplete, onCancel: vi.fn() })))
  const strength = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes('Strength'))!
  await act(async () => strength.click())
  await click('2')
  await click('Continue')
  await click('Add Exercise')
  enter('exercise-name', 'Metric Press')
  act(() => input('wave-toggle').click())
  enter('training-max', '60.5')
  await click('Add Exercise', host.querySelector('[role="dialog"]')!)
  expect(host.textContent).toContain('TM: 60.5 kg')
  await click('Continue')
  await click('Use these maxes')
  sqlite.exec(`CREATE TRIGGER fail_wave BEFORE INSERT ON wave_configs BEGIN SELECT RAISE(ABORT, 'Configuration failed'); END`)
  await click('Start Training')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Configuration failed')
  expect(rows('SELECT id FROM programs WHERE is_active = 1')).toEqual([{ id: 'p' }])
  sqlite.exec('DROP TRIGGER fail_wave')
  await click('Start Training')
  const [active] = rows('SELECT id FROM programs WHERE is_active = 1')
  expect(onComplete).toHaveBeenCalledWith(active.id)

  function Workout() {
    const { program } = useProgram(String(active.id))
    const press = program?.days[program.currentDay].exercises.find((exercise) => exercise.name === 'Metric Press')
    const week = press?.weeks?.[0]
    if (!press?.waveConfig || !week) return null
    return `${press.waveConfig.baseMax.toFixed(2)} lb · ${press.warmups?.length} warmups · ${press.weekSets?.[week.id].length} working sets`
  }
  await act(async () => root.render(createElement(Workout)))
  expect(host.textContent).toBe('133.38 lb · 2 warmups · 4 working sets')
})

it('preserves unedited canonical weights and validates decimal kg during wave conversion', async () => {
  useSettingsStore.getState().setRaw({ unit_system: 'kg' })
  await edit()
  expect(host.textContent).toContain('29.54 kg')
  await click('Edit Row')
  expect(input('exercise-weight').value).toBe('29.54')
  await click('Save Changes')
  expect(rows('SELECT default_weight FROM exercises')).toEqual([{ default_weight: 65.123 }])
  await edit('conversion')
  await click('Edit Row')
  act(() => input('wave-toggle').click())
  for (const invalid of ['', '-1', '0', '10kg']) {
    enter('training-max', invalid)
    await click('Save Changes')
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/training max/i)
    expect(rows('SELECT is_wave FROM exercises')).toEqual([{ is_wave: 0 }])
  }
  enter('training-max', '100.5')
  await click('Save Changes')
  const [max] = rows('SELECT value, block_num FROM training_maxes')
  expect(max.block_num).toBe(4)
  expect(max.value).toBeCloseTo(221.56, 2)
  expect(rows('SELECT base_max FROM wave_configs')).toEqual([{ base_max: max.value }])
  expect(rows('SELECT DISTINCT week_index FROM wave_weeks JOIN wave_week_sets ON wave_week_id = wave_weeks.id')).toHaveLength(4)
})

it('creates a new wave exercise in the current block and restores its pattern after toggling to standard', async () => {
  await edit()
  await click('+ Add Exercise')
  enter('exercise-name', 'Press')
  act(() => input('wave-toggle').click())
  enter('training-max', '155.5')
  await click('Add Exercise')
  expect(rows('SELECT value, block_num FROM training_maxes')).toEqual([{ value: 155.5, block_num: 4 }])
  const pattern = rows('SELECT * FROM wave_week_sets ORDER BY rowid')
  expect(pattern[0]).toMatchObject({ reps: 5, percentage: 0.7 })

  await edit('disable')
  await click('Edit Press')
  act(() => input('wave-toggle').click())
  enter('exercise-weight', '85.25')
  await click('Save Changes')
  expect(rows("SELECT is_wave, default_weight FROM exercises WHERE name = 'Press'")).toEqual([{ is_wave: 0, default_weight: 85.25 }])

  await edit('restore')
  await click('Edit Press')
  act(() => input('wave-toggle').click())
  expect(input('training-max').value).toBe('155.5')
  await click('Save Changes')
  expect(rows("SELECT is_wave FROM exercises WHERE name = 'Press'")).toEqual([{ is_wave: 1 }])
  expect(rows('SELECT * FROM wave_week_sets ORDER BY rowid')).toEqual(pattern)
  expect(rows('SELECT value, block_num FROM training_maxes')).toEqual([{ value: 155.5, block_num: 4 }])
})

it('does not revert a newer training max when only the name was edited', async () => {
  sqlite.exec(`UPDATE exercises SET is_wave = 1;
    INSERT INTO wave_configs (id, exercise_id, base_max) VALUES ('wc','row',125)`)
  await insertDefaultWaveConfig(db as unknown as Database, 'row', 125)
  await edit()
  await click('Edit Row')
  expect(input('training-max').value).toBe('125')
  enter('exercise-name', 'Cable Row')
  sqlite.exec("INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('latest','row',140,4)")
  await click('Save Changes')
  expect(rows('SELECT name FROM exercises')).toEqual([{ name: 'Cable Row' }])
  expect(rows('SELECT value FROM training_maxes')).toEqual([{ value: 140 }])
})

it('shows the latest effective TM, skips unchanged rounded values and appends edits to the live block', async () => {
  sqlite.exec(`UPDATE exercises SET is_wave = 1;
    INSERT INTO wave_configs (id, exercise_id, base_max) VALUES ('wc','row',125);
    INSERT INTO training_maxes (id, exercise_id, value, block_num) VALUES ('old','row',130,2), ('latest','row',150.123,4)`)
  await insertDefaultWaveConfig(db as unknown as Database, 'row', 125)
  useSettingsStore.getState().setRaw({ unit_system: 'kg' })
  await edit()
  await click('Edit Row')
  expect(input('training-max').value).toBe('68.09')
  await click('Save Changes')
  expect(rows('SELECT value FROM training_maxes ORDER BY rowid')).toEqual([{ value: 130 }, { value: 150.123 }])
  await edit('change')
  await click('Edit Row')
  enter('training-max', '80.25')
  sqlite.exec(`CREATE TRIGGER fail_save BEFORE INSERT ON training_maxes BEGIN SELECT RAISE(ABORT, 'Save failed'); END`)
  await click('Save Changes')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Save failed')
  expect(input('training-max').value).toBe('80.25')
  sqlite.exec('DROP TRIGGER fail_save')
  await click('Save Changes')
  expect(rows('SELECT base_max FROM wave_configs')).toEqual([{ base_max: 125 }])
  expect(rows('SELECT value, block_num FROM training_maxes ORDER BY rowid')).toEqual([
    { value: 130, block_num: 2 }, { value: 150.123, block_num: 4 }, { value: expect.closeTo(176.92, 2), block_num: 4 },
  ])
})
