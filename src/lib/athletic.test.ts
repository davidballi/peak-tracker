import { describe, expect, it } from 'vitest'
import { movement } from './athletic'

describe('movement across all programs', () => {
  it('recognizes bodyweight movements from standard, builder, and classic 531 keys', () => {
    for (const key of [
      'dips', 'pull_up', 'chin_up', 'push_up', 'pistol', 'step_up',
      'hang_leg_raise', 'ab_wheel', 'plyo_pushup',
      '531_chinup', '531_ab1', '531_ab2', '531_leg_raise',
    ]) {
      expect(movement(key), key).toMatchObject({ bodyweight: true })
    }
  })

  it('recognizes reps-only jumps and holds without loading them as 0 lb lifts', () => {
    for (const key of [
      'box_jump', 'broad_jump', 'band_walk', 'band_pull',
      'plank', 'side_plank_abd', 'copenhagen', 'spanish_squat_iso', 'side_lying_abd', 'dorsi',
    ]) {
      expect(movement(key), key).toMatchObject({ repsOnly: true })
    }
  })

  it('treats main barbell lifts and their classic 531 variants as plate-bearing', () => {
    for (const key of [
      'squat', '531_squat', 'bench', '531_bench', 'deadlift', '531_deadlift',
      'ohp', '531_ohp', 'front_squat', 'barbell_row', 'rdl', 'push_press',
      'hang_clean', 'bb_curl', '531_squat_bbb', '531_bench_bbb',
      '531_dl_bbb', '531_ohp_bbb', '531_good_morning',
    ]) {
      expect(movement(key).barbell, key).toBe(true)
    }
  })

  it('uses the same equipment for library items and typed exercise names', () => {
    for (const key of ['bench_press', 'back_squat', 'overhead_press', 'romanian_deadlift', 'hang_power_clean', 'barbell_curl']) {
      expect(movement(key).barbell, key).toBe(true)
    }
    expect(movement('hanging_leg_raise').bodyweight).toBe(true)
    expect(movement('ab_wheel_rollout').bodyweight).toBe(true)
    expect(movement('copenhagen_plank').repsOnly).toBe(true)
    expect(movement('incline_db_press').barbell).toBe(false)
  })

  it('does not show barbell plate math for dumbbells, cables, machines, or bodyweight', () => {
    for (const key of [
      'db_snatch', 'dips', 'pull_up', 'lat_pulldown', 'incline_db', 'db_row',
      '531_db_row', 'leg_press', 'leg_curl', 'face_pull', '531_face_pull',
      'cable_fly', 'bulgarian_split_squat', 'kettlebell_swing',
    ]) {
      expect(movement(key).barbell, key).toBe(false)
    }
  })

  it('preserves Athletic per-side handling for the classic DB row variant', () => {
    expect(movement('db_row').eachSide).toBe(true)
    expect(movement('531_db_row').eachSide).toBe(true)
    expect(movement('step_up').eachSide).toBe(true)
  })
})