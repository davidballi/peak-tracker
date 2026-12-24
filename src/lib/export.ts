import { invoke, isTauri } from '@tauri-apps/api/core'
import type Database from '@tauri-apps/plugin-sql'
import { getDb, withTransaction } from './db'
import { estimatedOneRepMax } from './calc'
import { deriveGoalAchievements } from './goal-progress'

interface CsvRow {
  started_at: string
  block_num: number
  week_index: number
  cycle: number
  day_name: string
  exercise_name: string
  set_index: number
  weight: number
  reps: number
}

function csvEscape(field: string): string {
  if (field.includes(',') || field.includes('"') || field.includes('\n')) {
    return `"${field.replace(/"/g, '""')}"`
  }
  return field
}

export async function buildCsvString(programId: string): Promise<string> {
  const db = await getDb()

  const rows = await db.select<CsvRow[]>(
    `SELECT
       wl.started_at,
       wl.block_num,
       wl.week_index,
       wl.cycle,
       d.name AS day_name,
       e.name AS exercise_name,
       sl.set_index,
       sl.weight,
       sl.reps
     FROM set_logs sl
     JOIN workout_logs wl ON sl.workout_log_id = wl.id
     JOIN days d ON wl.day_id = d.id
     JOIN exercises e ON sl.exercise_id = e.id
     WHERE wl.program_id = ?
       AND sl.is_completed = 1
       AND sl.weight IS NOT NULL
       AND sl.reps IS NOT NULL
     ORDER BY wl.started_at, wl.block_num, wl.week_index, wl.cycle, d.day_index, e.exercise_index, sl.set_index, sl.rowid`,
    [programId],
  )

  const header = 'date,block,week,cycle,day,exercise,set,weight_lb,reps,e1rm_lb'
  const lines = rows.map((r) => {
    const date = r.started_at.split(/[T ]/)[0]
    const week = r.week_index + 1
    const set = r.set_index + 1
    const e1rm = estimatedOneRepMax(r.weight, r.reps)
    return [
      csvEscape(date),
      r.block_num,
      week,
      r.cycle,
      csvEscape(r.day_name),
      csvEscape(r.exercise_name),
      set,
      r.weight,
      r.reps,
      e1rm,
    ].join(',')
  })

  return [header, ...lines].join('\n')
}

interface SetLogRow {
  id: string
  workout_log_id: string
  exercise_id: string
  set_index: number
  weight: number | null
  reps: number | null
  is_completed: number
  logged_at: string
}

interface WorkoutLogRow {
  id: string
  program_id: string
  day_id: string
  block_num: number
  week_index: number
  cycle: number
  started_at: string
  athletic_warmups: number | null
}

interface TrainingMaxRow {
  id: string
  exercise_id: string
  value: number
  block_num: number
  source: string
  created_at: string
}

interface NoteRow {
  id: string
  exercise_id: string | null
  workout_log_id: string | null
  note: string
  created_at: string
}

interface GoalRow {
  id: string
  exercise_id: string
  goal_type: string
  target_value: number
  deadline: string | null
  achieved_at: string | null
  created_at: string
}

interface SettingRow {
  key: string
  value: string
}

async function readBackup(db: Database, programId: string) {
  type MetadataRow = Record<string, string | number | null>
  const programs = await db.select<MetadataRow[]>(
    'SELECT * FROM programs WHERE id = ?', [programId],
  )
  if (!programs[0]) throw new Error('Program not found')
  const days = await db.select<MetadataRow[]>(
    'SELECT * FROM days WHERE program_id = ? ORDER BY day_index', [programId],
  )
  // Include archived exercises: historical UUIDs still refer to them.
  const exercises = await db.select<MetadataRow[]>(
    `SELECT e.* FROM exercises e JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ? ORDER BY d.day_index, e.exercise_index`, [programId],
  )
  const waveConfigs = await db.select<MetadataRow[]>(
    `SELECT wc.* FROM wave_configs wc
     JOIN exercises e ON wc.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ? ORDER BY d.day_index, e.exercise_index`, [programId],
  )
  const waveWarmups = await db.select<MetadataRow[]>(
    `SELECT wu.* FROM wave_warmups wu
     JOIN wave_configs wc ON wu.wave_config_id = wc.id
     JOIN exercises e ON wc.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ? ORDER BY wu.wave_config_id, wu.set_index`, [programId],
  )
  const waveWeeks = await db.select<MetadataRow[]>(
    `SELECT ww.* FROM wave_weeks ww
     JOIN wave_configs wc ON ww.wave_config_id = wc.id
     JOIN exercises e ON wc.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ? ORDER BY ww.wave_config_id, ww.week_index`, [programId],
  )
  const waveWeekSets = await db.select<MetadataRow[]>(
    `SELECT ws.* FROM wave_week_sets ws
     JOIN wave_weeks ww ON ws.wave_week_id = ww.id
     JOIN wave_configs wc ON ww.wave_config_id = wc.id
     JOIN exercises e ON wc.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ? ORDER BY ws.wave_week_id, ws.set_index`, [programId],
  )
  const bodyWeight = await db.select<MetadataRow[]>(
    'SELECT id, weight, unit, logged_at FROM body_weight_log ORDER BY logged_at',
  )

  const workoutLogs = await db.select<WorkoutLogRow[]>(
    'SELECT * FROM workout_logs WHERE program_id = ? ORDER BY started_at, block_num, week_index, cycle, rowid',
    [programId],
  )
  const setLogs = await db.select<SetLogRow[]>(
    `SELECT sl.* FROM set_logs sl
     JOIN workout_logs wl ON sl.workout_log_id = wl.id
     WHERE wl.program_id = ? ORDER BY sl.workout_log_id, sl.set_index, sl.rowid`,
    [programId],
  )
  const setsByWorkout = new Map<string, SetLogRow[]>()
  for (const set of setLogs) {
    const sets = setsByWorkout.get(set.workout_log_id)
    if (sets) sets.push(set)
    else setsByWorkout.set(set.workout_log_id, [set])
  }
  const workouts = workoutLogs.map((log) => ({ ...log, sets: setsByWorkout.get(log.id) ?? [] }))

  const trainingMaxes = await db.select<TrainingMaxRow[]>(
    `SELECT tm.id, tm.exercise_id, tm.value, tm.block_num, tm.source, tm.created_at
     FROM training_maxes tm
     JOIN exercises e ON tm.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ?
     ORDER BY tm.created_at, tm.rowid`,
    [programId],
  )

  const notes = await db.select<NoteRow[]>(
    `SELECT en.id, en.exercise_id, en.workout_log_id, en.note, en.created_at
     FROM exercise_notes en
     LEFT JOIN workout_logs wl ON en.workout_log_id = wl.id
     LEFT JOIN exercises e ON en.exercise_id = e.id
     LEFT JOIN days d ON e.day_id = d.id
     WHERE COALESCE(wl.program_id, d.program_id) = ?
     ORDER BY en.created_at, en.rowid`,
    [programId],
  )

  const goals = await db.select<GoalRow[]>(
    `SELECT sg.id, sg.exercise_id, sg.goal_type, sg.target_value, sg.deadline, sg.achieved_at, sg.created_at
     FROM strength_goals sg
     JOIN exercises e ON sg.exercise_id = e.id
     JOIN days d ON e.day_id = d.id
     WHERE d.program_id = ?
     ORDER BY sg.created_at`,
    [programId],
  )

  const settingsRows = await db.select<SettingRow[]>(
    `SELECT key, value FROM user_settings`,
  )
  const settings: Record<string, string> = {}
  for (const row of settingsRows) {
    settings[row.key] = row.value
  }

  return {
    exportedAt: new Date().toISOString(),
    version: '1.2.0',
    weightUnit: 'lb',
    program: programs[0],
    days,
    exercises,
    waveConfigs,
    waveWarmups,
    waveWeeks,
    waveWeekSets,
    bodyWeight,
    workouts,
    trainingMaxes,
    notes,
    goals: deriveGoalAchievements(goals, setLogs),
    settings,
  }
}

export async function buildJsonBackup(programId: string): Promise<string> {
  const backup = await withTransaction((db) => readBackup(db, programId))
  return JSON.stringify(backup, null, 2)
}

export async function shareFile(
  content: string,
  filename: string,
  mimeType: string,
): Promise<void> {
  // WKWebView has no download manager and may lose transient activation
  // while reading the backup. Let UIKit present the file directly.
  if (isTauri() && await invoke<boolean>('share_export', { content, filename })) return
  const file = new File([content], filename, { type: mimeType })
  const data = { files: [file] }
  if (navigator.share && navigator.canShare?.(data)) {
    try {
      await navigator.share(data)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
    return
  }

  if (!URL.createObjectURL || !('download' in HTMLAnchorElement.prototype)) {
    throw new Error('File sharing is not supported on this device.')
  }
  const url = URL.createObjectURL(file)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}
