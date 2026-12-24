import type { ExerciseWithWave } from '../types/program'
import { roundToNearest5 } from './calc'
import { libraryKey } from './exercise-library'
import type { SetLogState } from './workout-session'

export const ATHLETIC_ID = '531-athletic-v1'

export function athleticWarmups(s1Weight: number): [number, number] {
  if (s1Weight >= 175) return [95, 135]
  if (s1Weight <= 50) return [45, 45]
  return [45, Math.max(45, roundToNearest5((45 + s1Weight) / 2))]
}

const alternatives = [
  ['step_up', 'pistol'], ['leg_curl', 'rdl'], ['cable_fly', 'push_up'],
  ['lat_pulldown', 'pull_up'], ['chest_row', 'db_row'], ['face_pull', 'band_pull'],
]
const jumps = ['box_jump', 'broad_jump']
const optional = [...jumps, 'cable_fly', 'push_up']

// Movement identity is based on the exercise key, not the program. The same
// movement can appear in Wave Periodization, WorkoutBuilder output, Classic
// 5/3/1, and Athletic, and should retain its modality in every one of them.
const bodyweightKeys = new Set([
  'dips', 'pull_up', 'chin_up', 'push_up', 'pistol', 'step_up',
  'plyo_pushup', 'hang_leg_raise', 'ab_wheel',
  '531_chinup', '531_ab1', '531_ab2', '531_leg_raise',
])
const repsOnlyKeys = new Set([
  ...jumps, 'band_walk', 'band_pull',
  'plank', 'side_plank_abd', 'copenhagen', 'spanish_squat_iso',
  'side_lying_abd', 'dorsi',
])
const eachSideKeys = new Set([
  'pistol', 'step_up', 'band_walk', 'landmine_rotation', 'db_row', '531_db_row', 'db_snatch',
])

// Only movements that are actually loaded on a barbell should display
// bar-plus-plate math. Keep this explicit: dumbbells, cables, machines, and
// bodyweight movements may exceed `barWeight` without a barbell being used.
const barbellKeys = new Set([
  'squat', 'front_squat', 'bench', 'deadlift', 'ohp', 'barbell_row',
  'push_press', 'hang_clean', 'rdl', 'bb_curl', 'trap_jump',
  '531_squat', '531_bench', '531_deadlift', '531_ohp',
  '531_squat_bbb', '531_bench_bbb', '531_dl_bbb', '531_ohp_bbb',
  '531_good_morning',
])

export function movement(exerciseKey: string) {
  const key = libraryKey(exerciseKey)
  return {
    bodyweight: bodyweightKeys.has(key),
    repsOnly: repsOnlyKeys.has(key),
    eachSide: eachSideKeys.has(key),
    barbell: barbellKeys.has(key),
  }
}

// Both variants have real exercise IDs. Resolve the session from its saved rows,
// so switching equipment never renames an exercise or moves historical sets.
export function athleticSlots(
  exercises: ExerciseWithWave[], block: number, week: number,
  choices: Record<string, string>, logs: Record<string, SetLogState>,
) {
  const used = new Set<string>()
  const logged = new Set(Object.values(logs).map(row => row.exerciseId))
  return exercises.flatMap(ex => {
    if (used.has(ex.id)) return []
    const pair = alternatives.find(keys => keys.includes(ex.exerciseKey))
    const options = pair
      ? pair.flatMap(key => exercises.filter(e => e.exerciseKey === key))
      : [ex]
    options.forEach(e => used.add(e.id))
    const recorded = options.filter(e => logged.has(e.id))
    const canSkip = optional.includes(ex.exerciseKey)
    const choice = choices[ex.id]
    const selected = recorded.length ? recorded : [options.find(e => e.id === choice) ?? options[0]]
    return selected.map(item => {
      const jump = jumps.includes(item.exerciseKey)
      const sets = week === 3 ? Math.ceil(item.sets / 2)
        : jump && block === 1 && week === 0 ? Math.min(2, item.sets) : item.sets
      // Keep logged rows visible even after a prescription is shortened.
      const count = Object.values(logs).reduce((n, row) =>
        row.exerciseId === item.id ? Math.max(n, row.setIndex + 1) : n, sets)
      return {
        id: ex.id, options, locked: recorded.length > 0, canSkip,
        skipped: canSkip && !recorded.length && (choice === 'skip' || (!choice && jump && week === 3)),
        exercise: { ...item, sets: count },
      }
    })
  })
}
