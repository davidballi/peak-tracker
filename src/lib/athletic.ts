import type { ExerciseWithWave } from '../types/program'
import { roundToNearest5 } from './calc'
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

export function movement(key: string) {
  return {
    bodyweight: ['dips', 'pull_up', 'push_up', 'pistol', 'step_up'].includes(key),
    repsOnly: [...jumps, 'band_walk', 'band_pull'].includes(key),
    eachSide: ['pistol', 'step_up', 'band_walk', 'landmine_rotation', 'db_row'].includes(key),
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
