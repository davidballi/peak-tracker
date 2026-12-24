import { v4 as uuid } from 'uuid'
import type Database from '@tauri-apps/plugin-sql'
import { withTransaction } from './db'
import { PEAK_STRENGTH_TEMPLATE, FIVE_THREE_ONE_TEMPLATE, ATHLETIC_TEMPLATE } from './templates'
import type { ProgramTemplate, TemplateExercise } from '../types/template'
import type { GeneratedProgram } from './program-generator'
import { insertDefaultWaveConfig } from './wave-defaults'
import { MAX_REPS } from './calc'
import { trainingMaxError, prescriptionError } from './exercise-limits'

export function activateProgram(programId: string): Promise<string> {
  return withTransaction(async (db) => {
    const [program] = await db.select<Array<{ id: string }>>('SELECT id FROM programs WHERE id = ?', [programId])
    if (!program) throw new Error('This program is no longer available.')
    await db.execute('UPDATE programs SET is_active = 0 WHERE is_active = 1')
    await db.execute('UPDATE programs SET is_active = 1 WHERE id = ?', [programId])
    return programId
  })
}

function validateTrainingMax(max: number, name = 'wave exercise') {
  const error = trainingMaxError(max)
  if (error) throw new Error(`${name}: ${error}`)
}

function validatePrescription(sets: number, reps: number, weight: number, name: string) {
  const error = prescriptionError(sets, reps, weight)
  if (error) throw new Error(`${name}: ${error}`)
}

function validateWaveSet(set: { reps: number; percentage: number }, name: string) {
  if (!Number.isSafeInteger(set.reps) || set.reps <= 0 || set.reps > MAX_REPS || !Number.isFinite(set.percentage) || set.percentage <= 0) {
    throw new Error(`Invalid wave set for ${name}.`)
  }
}

/** Keep the original pattern and base max when editing an existing wave. */
export async function saveWaveConfig(db: Database, exerciseId: string, max: number, initialMax?: number | null) {
  validateTrainingMax(max)
  const [row] = await db.select<Array<{ block_num: number; config_id: string | null; current_max: number | null }>>(
    `SELECT p.block_num, wc.id AS config_id, COALESCE(
       (SELECT value FROM training_maxes WHERE exercise_id = e.id ORDER BY created_at DESC, rowid DESC LIMIT 1),
       wc.base_max
     ) AS current_max
     FROM exercises e JOIN days d ON d.id = e.day_id JOIN programs p ON p.id = d.program_id
     LEFT JOIN wave_configs wc ON wc.exercise_id = e.id
     WHERE e.id = ?`, [exerciseId],
  )
  if (!row) throw new Error('Exercise not found.')
  if (!row.config_id) {
    await db.execute('INSERT INTO wave_configs (id, exercise_id, base_max) VALUES (?, ?, ?)', [uuid(), exerciseId, max])
    await insertDefaultWaveConfig(db, exerciseId, max)
  }
  // Editing another field must not roll back a max changed since the form opened.
  if (row.current_max !== max && (max !== initialMax || row.current_max === null)) {
    await db.execute(
      `INSERT INTO training_maxes (id, exercise_id, value, block_num, source) VALUES (?, ?, ?, ?, 'manual')`,
      [uuid(), exerciseId, max, row.block_num],
    )
  }
}

/**
 * Seed a program template into the database.
 * Uses deterministic IDs so that double-calls (e.g. React StrictMode)
 * produce identical rows and INSERT OR IGNORE is truly idempotent.
 */
async function seedTemplate(db: Database, template: ProgramTemplate): Promise<void> {

  await db.execute(
    `INSERT OR IGNORE INTO program_templates (id, name, author, description, days_per_week) VALUES (?, ?, ?, ?, ?)`,
    [template.id, template.name, template.author, template.description, template.days.length],
  )

  for (let di = 0; di < template.days.length; di++) {
    const day = template.days[di]
    for (let ei = 0; ei < day.exercises.length; ei++) {
      const ex: TemplateExercise = day.exercises[ei]
      if (!ex.isWave) validatePrescription(ex.sets, ex.reps, ex.defaultWeight, ex.name)
      const etId = `${template.id}_d${di}_e${ei}`
      await db.execute(
        `INSERT OR IGNORE INTO exercise_templates (id, template_id, day_index, day_name, day_subtitle, day_focus, exercise_index, exercise_key, name, category, sets, reps, default_weight, note, is_wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [etId, template.id, di, day.name, day.subtitle, day.focus, ei, ex.id, ex.name, ex.category, ex.sets, ex.reps, ex.defaultWeight, ex.note, ex.isWave ? 1 : 0],
      )

      if (ex.isWave) {
        if (!ex.wave) throw new Error(`Missing wave configuration for ${ex.name}.`)
        validateTrainingMax(ex.wave.baseMax, ex.name)
        const wcId = `${etId}_wc`
        await db.execute(
          `INSERT OR IGNORE INTO wave_config_templates (id, exercise_template_id, base_max) VALUES (?, ?, ?)`,
          [wcId, etId, ex.wave.baseMax],
        )

        for (let wi = 0; wi < ex.wave.warmup.length; wi++) {
          const w = ex.wave.warmup[wi]
          await db.execute(
            `INSERT OR IGNORE INTO wave_warmup_templates (id, wave_config_id, set_index, reps, percentage) VALUES (?, ?, ?, ?, ?)`,
            [`${wcId}_wu${wi}`, wcId, wi, w.reps, w.pct],
          )
        }

        for (let wki = 0; wki < ex.wave.weeks.length; wki++) {
          const wk = ex.wave.weeks[wki]
          const wwId = `${wcId}_wk${wki}`
          await db.execute(
            `INSERT OR IGNORE INTO wave_week_templates (id, wave_config_id, week_index, label) VALUES (?, ?, ?, ?)`,
            [wwId, wcId, wki, wk.label],
          )
          for (let si = 0; si < wk.sets.length; si++) {
            const s = wk.sets[si]
            await db.execute(
              `INSERT OR IGNORE INTO wave_week_set_templates (id, wave_week_id, set_index, reps, percentage, is_backoff) VALUES (?, ?, ?, ?, ?, ?)`,
              [`${wwId}_s${si}`, wwId, si, s.reps, s.pct, s.backoff ? 1 : 0],
            )
          }
        }
      }
    }
  }
}

/**
 * Fork a template into a user program. Deep copies all template data
 * into the user-editable program/days/exercises tables.
 * Returns the new program ID.
 */
export function forkTemplate(templateId: string): Promise<string> {
  return withTransaction((db) => _forkTemplate(db, templateId))
}

async function _forkTemplate(db: Database, templateId: string): Promise<string> {
  const programId = uuid()

  // Get template info
  const templates = await db.select<Array<{ name: string }>>(
    `SELECT name FROM program_templates WHERE id = ?`,
    [templateId],
  )
  if (templates.length === 0) throw new Error(`Template ${templateId} not found`)

  // Deactivate all existing programs
  await db.execute(`UPDATE programs SET is_active = 0`)

  // Create program
  await db.execute(
    `INSERT INTO programs (id, name, source_template_id, current_day, current_week, block_num, is_active) VALUES (?, ?, ?, 0, 0, 1, 1)`,
    [programId, templates[0].name, templateId],
  )

  // Get all exercise templates for this template, grouped by day
  const exerciseTemplates = await db.select<Array<{
    id: string; day_index: number; day_name: string; day_subtitle: string; day_focus: string;
    exercise_index: number; exercise_key: string; name: string; category: string;
    sets: number; reps: number; default_weight: number; note: string; is_wave: number;
  }>>(
    `SELECT * FROM exercise_templates WHERE template_id = ? ORDER BY day_index, exercise_index`,
    [templateId],
  )

  // Group by day_index to create days
  const dayMap = new Map<number, { name: string; subtitle: string; focus: string; dayId: string }>()
  for (const et of exerciseTemplates) {
    if (!dayMap.has(et.day_index)) {
      const dayId = uuid()
      dayMap.set(et.day_index, { name: et.day_name, subtitle: et.day_subtitle, focus: et.day_focus, dayId })
      await db.execute(
        `INSERT INTO days (id, program_id, day_index, name, subtitle, focus) VALUES (?, ?, ?, ?, ?, ?)`,
        [dayId, programId, et.day_index, et.day_name, et.day_subtitle, et.day_focus],
      )
    }
  }

  // Create exercises + wave configs
  for (const et of exerciseTemplates) {
    const dayInfo = dayMap.get(et.day_index)!
    if (!et.is_wave) validatePrescription(et.sets, et.reps, et.default_weight, et.name)
    const exerciseId = uuid()
    await db.execute(
      `INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, reps, default_weight, note, is_wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [exerciseId, dayInfo.dayId, et.exercise_index, et.exercise_key, et.name, et.category, et.sets, et.reps, et.default_weight, et.note, et.is_wave],
    )

    if (et.is_wave) {
      // Copy wave config
      const waveConfigs = await db.select<Array<{ id: string; base_max: number }>>(
        `SELECT * FROM wave_config_templates WHERE exercise_template_id = ?`,
        [et.id],
      )
      const wc = waveConfigs[0]
      if (!wc) throw new Error(`Missing wave configuration for ${et.name}.`)
      validateTrainingMax(wc.base_max, et.name)
      const newWcId = uuid()
      await db.execute(
        `INSERT INTO wave_configs (id, exercise_id, base_max) VALUES (?, ?, ?)`,
        [newWcId, exerciseId, wc.base_max],
      )

      const warmups = await db.select<Array<{ set_index: number; reps: number; percentage: number }>>(
        `SELECT set_index, reps, percentage FROM wave_warmup_templates WHERE wave_config_id = ? ORDER BY set_index`,
        [wc.id],
      )
      for (const w of warmups) {
        validateWaveSet(w, et.name)
        await db.execute(
          `INSERT INTO wave_warmups (id, wave_config_id, set_index, reps, percentage) VALUES (?, ?, ?, ?, ?)`,
          [uuid(), newWcId, w.set_index, w.reps, w.percentage],
        )
      }

      const weeks = await db.select<Array<{ id: string; week_index: number; label: string }>>(
        `SELECT id, week_index, label FROM wave_week_templates WHERE wave_config_id = ? ORDER BY week_index`,
        [wc.id],
      )
      if (weeks.length !== 4 || weeks.some((week, index) => week.week_index !== index)) {
        throw new Error(`Incomplete wave weeks for ${et.name}.`)
      }
      for (const wk of weeks) {
        const newWwId = uuid()
        await db.execute(
          `INSERT INTO wave_weeks (id, wave_config_id, week_index, label) VALUES (?, ?, ?, ?)`,
          [newWwId, newWcId, wk.week_index, wk.label],
        )
        const sets = await db.select<Array<{ set_index: number; reps: number; percentage: number; is_backoff: number }>>(
          `SELECT set_index, reps, percentage, is_backoff FROM wave_week_set_templates WHERE wave_week_id = ? ORDER BY set_index`,
          [wk.id],
        )
        if (!sets.length) throw new Error(`Missing wave sets for ${et.name}.`)
        for (const s of sets) {
          validateWaveSet(s, et.name)
          await db.execute(
            `INSERT INTO wave_week_sets (id, wave_week_id, set_index, reps, percentage, is_backoff) VALUES (?, ?, ?, ?, ?, ?)`,
            [uuid(), newWwId, s.set_index, s.reps, s.percentage, s.is_backoff],
          )
        }
      }

      await db.execute(
        `INSERT INTO training_maxes (id, exercise_id, value, block_num, source) VALUES (?, ?, ?, 1, 'template')`,
        [uuid(), exerciseId, wc.base_max],
      )
    }
  }

  return programId
}

/**
 * Create a program from the program builder wizard output.
 * Similar to forkTemplate but data comes from an in-memory GeneratedProgram
 * rather than template DB tables, and source_template_id is NULL.
 * Returns the new program ID.
 */
export function createProgramFromBuilder(program: GeneratedProgram): Promise<string> {
  return withTransaction((db) => _createProgramFromBuilder(db, program))
}

async function _createProgramFromBuilder(db: Database, program: GeneratedProgram): Promise<string> {
  const programId = uuid()

  // Deactivate all existing programs
  await db.execute(`UPDATE programs SET is_active = 0`)

  // Create program (source_template_id is NULL — not from a template)
  await db.execute(
    `INSERT INTO programs (id, name, source_template_id, current_day, current_week, block_num, is_active) VALUES (?, ?, NULL, 0, 0, 1, 1)`,
    [programId, program.name],
  )

  // Create days + exercises
  for (let di = 0; di < program.days.length; di++) {
    const day = program.days[di]
    const dayId = uuid()

    await db.execute(
      `INSERT INTO days (id, program_id, day_index, name, subtitle, focus) VALUES (?, ?, ?, ?, ?, ?)`,
      [dayId, programId, di, day.name, day.subtitle, day.focus],
    )

    for (let ei = 0; ei < day.exercises.length; ei++) {
      const ex = day.exercises[ei]
      const exerciseId = uuid()

      if (ex.isWave) {
        // Wave exercises: sets/reps/weight managed by wave config
        validateTrainingMax(ex.baseMax, ex.name)
        await db.execute(
          `INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, reps, default_weight, note, is_wave) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 1)`,
          [exerciseId, dayId, ei, ex.key, ex.name, ex.category, ex.note],
        )

        await saveWaveConfig(db, exerciseId, ex.baseMax)
      } else {
        // Standard exercises: use actual sets/reps/weight
        validatePrescription(ex.sets, ex.reps, ex.defaultWeight, ex.name)
        await db.execute(
          `INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, sets, reps, default_weight, note, is_wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [exerciseId, dayId, ei, ex.key, ex.name, ex.category, ex.sets, ex.reps, ex.defaultWeight, ex.note],
        )
      }
    }
  }

  return programId
}

/**
 * Run on first launch: seed built-in templates if they don't exist.
 * All template writes share one pinned transaction, including child rows.
 */
export function seedIfNeeded(): Promise<void> {
  return withTransaction((db) => _seedIfNeeded(db))
}

async function _seedIfNeeded(db: Database): Promise<void> {

  for (const template of [PEAK_STRENGTH_TEMPLATE, FIVE_THREE_ONE_TEMPLATE, ATHLETIC_TEMPLATE]) {
    const existing = await db.select<Array<{ id: string }>>(
      `SELECT id FROM program_templates WHERE id = ?`, [template.id],
    )
    if (!existing.length) await seedTemplate(db, template)
    else if (template === PEAK_STRENGTH_TEMPLATE) {
      await db.execute(
        'UPDATE program_templates SET description = ? WHERE id = ? AND description != ?',
        [template.description, template.id, template.description],
      )
    }
  }

  // Rename "Peak Strength" → "Wave Periodization" in existing data
  await db.execute(
    `UPDATE program_templates SET name = 'Wave Periodization', author = 'Forge' WHERE id = ? AND name = 'Peak Strength'`,
    [PEAK_STRENGTH_TEMPLATE.id],
  )
  await db.execute(
    `UPDATE programs SET name = 'Wave Periodization' WHERE name = 'Peak Strength'`,
  )

  // Positions are editable ordering metadata, never identity. In particular,
  // do not merge exercise history (or template rows) on day/index collisions.
}
