import type { ProgramTemplate } from '../types/template'
import { ATHLETIC_ID } from './athletic'

/**
 * Wave Periodization template — default 4-day program.
 * This is the default template seeded into program_templates on first launch.
 */
export const PEAK_STRENGTH_TEMPLATE: ProgramTemplate = {
  id: 'peak-strength-v1',
  name: 'Wave Periodization',
  author: 'Forge',
  description: 'Wave-loaded periodization: 3 working weeks + 1 deload. 4 days/week targeting squat, bench, OHP, and deadlift with technical primers, supersets, and accessories. TM progression: after each deload, add 10 lb to squat/deadlift and 5 lb to bench/OHP.',
  days: [
    {
      id: 'day1',
      name: 'Day 1',
      subtitle: 'Lower Body Strength',
      focus: 'Squat + Posterior Chain',
      exercises: [
        { id: 'db_snatch', name: 'DB Snatch (each arm)', category: 'tech', sets: 3, reps: 3, defaultWeight: 55, note: 'Explosive from floor. CNS primer.' },
        {
          id: 'squat', name: 'Back Squat', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: 'Parallel depth this cycle - stop at ~90 deg knee flexion. Control the descent.', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 3, pct: 0.55 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.70 }, { reps: 5, pct: 0.75 }, { reps: 3, pct: 0.80 }, { reps: 8, pct: 0.70, backoff: true }] },
              { label: 'Wk2 (4s)', sets: [{ reps: 4, pct: 0.75 }, { reps: 4, pct: 0.80 }, { reps: 4, pct: 0.825 }, { reps: 6, pct: 0.75, backoff: true }] },
              { label: 'Wk3 (3s)', sets: [{ reps: 3, pct: 0.80 }, { reps: 2, pct: 0.85 }, { reps: 2, pct: 0.875 }, { reps: 5, pct: 0.80, backoff: true }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }, { reps: 1, pct: 0.75 }] },
            ],
            baseMax: 325,
          },
        },
        { id: 'side_plank_abd', name: 'Side Plank w/ Hip Abduction', category: 'ss', sets: 3, reps: 1, defaultWeight: 0, note: '30s each side. Superset w/ squat. Top leg lifts and holds - glute med.' },
        { id: 'rdl', name: 'Romanian Deadlift', category: 'acc', sets: 3, reps: 8, defaultWeight: 225, note: 'Control the eccentric.' },
        { id: 'bulgarian_split_squat', name: 'Bulgarian Split Squat', category: 'acc', sets: 3, reps: 8, defaultWeight: 40, note: 'Each leg. Front shin near vertical, moderate depth. Control the descent.' },
        { id: 'leg_ext', name: 'Leg Extension', category: 'acc', sets: 3, reps: 12, defaultWeight: 100, note: 'Slow 3s eccentric. Partial range - stop short of lockout.' },
        { id: 'leg_curl', name: 'Prone Leg Curl', category: 'acc', sets: 3, reps: 12, defaultWeight: 110, note: '' },
        { id: 'calf_raise', name: 'Calf Raise', category: 'acc', sets: 2, reps: 20, defaultWeight: 185, note: '' },
        { id: 'dorsi', name: 'Toe Dorsiflexion', category: 'acc', sets: 2, reps: 20, defaultWeight: 0, note: '' },
        { id: 'spanish_squat_iso', name: 'Spanish Squat (Isometric)', category: 'acc', sets: 5, reps: 1, defaultWeight: 0, note: '45s hold @ ~70% effort. Quad tendon - do before squats if it barks.' },
      ],
    },
    {
      id: 'day2',
      name: 'Day 2',
      subtitle: 'Upper Body Strength',
      focus: 'Bench Press + Chest/Tri',
      exercises: [
        { id: 'push_press', name: 'Push Press', category: 'tech', sets: 3, reps: 3, defaultWeight: 145, note: 'Explosive leg drive. Prime for bench.' },
        {
          id: 'bench', name: 'Bench Press', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 3, pct: 0.55 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.70 }, { reps: 5, pct: 0.75 }, { reps: 3, pct: 0.80 }, { reps: 8, pct: 0.70, backoff: true }] },
              { label: 'Wk2 (4s)', sets: [{ reps: 4, pct: 0.75 }, { reps: 4, pct: 0.80 }, { reps: 4, pct: 0.825 }, { reps: 6, pct: 0.75, backoff: true }] },
              { label: 'Wk3 (3s)', sets: [{ reps: 3, pct: 0.80 }, { reps: 2, pct: 0.85 }, { reps: 2, pct: 0.90 }, { reps: 5, pct: 0.80, backoff: true }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }, { reps: 1, pct: 0.75 }] },
            ],
            baseMax: 270,
          },
        },
        { id: 'plyo_pushup', name: 'Plyo Push-Up', category: 'ss', sets: 3, reps: 5, defaultWeight: 0, note: 'Superset w/ bench. Explosive - hands leave the floor.' },
        { id: 'incline_db', name: 'Incline DB Press', category: 'acc', sets: 3, reps: 10, defaultWeight: 65, note: 'Full ROM. DBs each hand.' },
        { id: 'lat_pd_d2', name: 'Lat Pulldown', category: 'ss', sets: 3, reps: 10, defaultWeight: 130, note: 'Superset w/ incline. Antagonist.' },
        { id: 'dips', name: 'Dips', category: 'acc', sets: 3, reps: 10, defaultWeight: 0, note: 'BW or +25. Lean forward.' },
        { id: 'chest_fly', name: 'Chest Fly', category: 'acc', sets: 3, reps: 12, defaultWeight: 50, note: 'DB or machine.' },
        { id: 'tri_ext', name: 'Tricep Extension', category: 'acc', sets: 3, reps: 12, defaultWeight: 90, note: 'Pump finisher.' },
        { id: 'wsitup_b', name: 'Weighted Sit-Up', category: 'acc', sets: 4, reps: 12, defaultWeight: 35, note: 'Core finisher.' },
      ],
    },
    {
      id: 'day3',
      name: 'Day 3',
      subtitle: 'Athletic / Dynamic',
      focus: 'OHP + Unilateral + Core',
      exercises: [
        { id: 'kettlebell_swing', name: 'Kettlebell Swing', category: 'tech', sets: 4, reps: 8, defaultWeight: 70, note: 'Hip hinge power. No catch - protects the knee.' },
        {
          id: 'ohp', name: 'Overhead Press', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 3, pct: 0.55 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.70 }, { reps: 5, pct: 0.75 }, { reps: 3, pct: 0.80 }, { reps: 8, pct: 0.70, backoff: true }] },
              { label: 'Wk2 (4s)', sets: [{ reps: 4, pct: 0.75 }, { reps: 4, pct: 0.80 }, { reps: 4, pct: 0.825 }, { reps: 6, pct: 0.75, backoff: true }] },
              { label: 'Wk3 (3s)', sets: [{ reps: 3, pct: 0.80 }, { reps: 2, pct: 0.85 }, { reps: 2, pct: 0.90 }, { reps: 5, pct: 0.80, backoff: true }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }, { reps: 1, pct: 0.75 }] },
            ],
            baseMax: 190,
          },
        },
        { id: 'hang_leg_raise', name: 'Hanging Leg Raise', category: 'ss', sets: 4, reps: 10, defaultWeight: 0, note: 'Superset w/ OHP. Trunk control.' },
        { id: 'landmine_press', name: 'Single-Arm Landmine Press', category: 'acc', sets: 3, reps: 10, defaultWeight: 45, note: 'Each arm. Standing - resist the trunk rotation. Weight is the plate load.' },
        { id: 'copenhagen', name: 'Copenhagen Plank', category: 'acc', sets: 3, reps: 1, defaultWeight: 0, note: '30s each side. Adductor - start knee-supported, progress to full.' },
        { id: 'lat_raise', name: 'Lateral Raise', category: 'acc', sets: 3, reps: 12, defaultWeight: 22.5, note: '' },
        { id: 'incline_db_curl', name: 'Incline DB Curl', category: 'acc', sets: 3, reps: 12, defaultWeight: 20, note: 'Bench at 45-60 deg. Let the arms hang dead behind you - do not swing them forward.' },
        { id: 'preacher_curl', name: 'Preacher Curl', category: 'acc', sets: 3, reps: 12, defaultWeight: 50, note: 'Full stretch at the bottom, controlled. EZ bar or machine.' },
        { id: 'farmer_carry', name: 'Suitcase Carry (each side)', category: 'acc', sets: 3, reps: 1, defaultWeight: 70, note: '40 yards each side. Unilateral - resist the side-bend.' },
        { id: 'side_lying_abd', name: 'Side-Lying Hip Abduction', category: 'acc', sets: 3, reps: 15, defaultWeight: 0, note: 'Each side. Slow, no hip rotation - glute med.' },
      ],
    },
    {
      id: 'day4',
      name: 'Day 4',
      subtitle: 'Upper Hypertrophy + Pull',
      focus: 'Deadlift + Back/Bicep',
      exercises: [
        { id: 'trap_jump', name: 'Trap Bar Pull (from blocks)', category: 'tech', sets: 3, reps: 3, defaultWeight: 0, note: 'Explosive intent, no jump. Moderate load.' },
        {
          id: 'deadlift', name: 'Deadlift', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 3, pct: 0.55 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.70 }, { reps: 5, pct: 0.75 }, { reps: 3, pct: 0.80 }, { reps: 8, pct: 0.70, backoff: true }] },
              { label: 'Wk2 (4s)', sets: [{ reps: 4, pct: 0.75 }, { reps: 4, pct: 0.80 }, { reps: 4, pct: 0.825 }, { reps: 6, pct: 0.75, backoff: true }] },
              { label: 'Wk3 (3s)', sets: [{ reps: 3, pct: 0.80 }, { reps: 2, pct: 0.85 }, { reps: 2, pct: 0.90 }, { reps: 5, pct: 0.80, backoff: true }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }, { reps: 1, pct: 0.75 }] },
            ],
            baseMax: 405,
          },
        },
        { id: 'ab_wheel', name: 'Ab Wheel Rollout', category: 'ss', sets: 3, reps: 10, defaultWeight: 0, note: 'Superset w/ deadlift.' },
        { id: 'seated_row', name: 'Seated Cable Row', category: 'acc', sets: 4, reps: 10, defaultWeight: 140, note: 'Squeeze at chest.' },
        { id: 'face_pull', name: 'Face Pull', category: 'ss', sets: 3, reps: 15, defaultWeight: 0, note: 'Light. Rear delt / cuff health.' },
        { id: 'lat_pd_d4', name: 'Lat Pulldown (wide)', category: 'acc', sets: 3, reps: 10, defaultWeight: 130, note: '' },
        { id: 'bb_curl', name: 'Barbell Curl', category: 'acc', sets: 3, reps: 10, defaultWeight: 80, note: '' },
        { id: 'farmer_carry_d4', name: "Farmer's Carry / Plate Pinch", category: 'acc', sets: 2, reps: 1, defaultWeight: 0, note: '30s hold. Grip finisher.' },
      ],
    },
  ],
}

/**
 * Wendler's 5/3/1 template — classic 4-day periodization.
 * Week 1: 5/5/5+  Week 2: 3/3/3+  Week 3: 5/3/1+  Deload: 5/5/5
 */
export const FIVE_THREE_ONE_TEMPLATE: ProgramTemplate = {
  id: '531-classic-v1',
  name: "Wendler's 5/3/1",
  author: 'Jim Wendler',
  description: 'Classic 4-day strength program. Each day focuses on one main lift with 5/3/1 wave loading and Boring But Big accessories.',
  days: [
    {
      id: '531_day1',
      name: 'Day 1',
      subtitle: 'Squat Day',
      focus: 'Squat + Leg Accessories',
      exercises: [
        {
          id: '531_squat', name: 'Back Squat', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 3, pct: 0.60 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.65 }, { reps: 5, pct: 0.75 }, { reps: 5, pct: 0.85 }] },
              { label: 'Wk2 (3s)', sets: [{ reps: 3, pct: 0.70 }, { reps: 3, pct: 0.80 }, { reps: 3, pct: 0.90 }] },
              { label: 'Wk3 (1s)', sets: [{ reps: 5, pct: 0.75 }, { reps: 3, pct: 0.85 }, { reps: 1, pct: 0.95 }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }] },
            ],
            baseMax: 300,
          },
        },
        { id: '531_squat_bbb', name: 'Squat (BBB 5x10)', category: 'acc', sets: 5, reps: 10, defaultWeight: 150, note: 'Boring But Big. 50-60% TM.' },
        { id: '531_leg_curl', name: 'Leg Curl', category: 'acc', sets: 5, reps: 10, defaultWeight: 90, note: '' },
        { id: '531_ab1', name: 'Hanging Leg Raise', category: 'acc', sets: 5, reps: 15, defaultWeight: 0, note: '' },
      ],
    },
    {
      id: '531_day2',
      name: 'Day 2',
      subtitle: 'Bench Day',
      focus: 'Bench Press + Push Accessories',
      exercises: [
        {
          id: '531_bench', name: 'Bench Press', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 3, pct: 0.60 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.65 }, { reps: 5, pct: 0.75 }, { reps: 5, pct: 0.85 }] },
              { label: 'Wk2 (3s)', sets: [{ reps: 3, pct: 0.70 }, { reps: 3, pct: 0.80 }, { reps: 3, pct: 0.90 }] },
              { label: 'Wk3 (1s)', sets: [{ reps: 5, pct: 0.75 }, { reps: 3, pct: 0.85 }, { reps: 1, pct: 0.95 }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }] },
            ],
            baseMax: 225,
          },
        },
        { id: '531_bench_bbb', name: 'Bench Press (BBB 5x10)', category: 'acc', sets: 5, reps: 10, defaultWeight: 115, note: 'Boring But Big. 50-60% TM.' },
        { id: '531_db_row', name: 'DB Row', category: 'acc', sets: 5, reps: 10, defaultWeight: 60, note: '' },
        { id: '531_ab2', name: 'Ab Wheel Rollout', category: 'acc', sets: 5, reps: 10, defaultWeight: 0, note: '' },
      ],
    },
    {
      id: '531_day3',
      name: 'Day 3',
      subtitle: 'Deadlift Day',
      focus: 'Deadlift + Posterior Chain',
      exercises: [
        {
          id: '531_deadlift', name: 'Deadlift', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 3, pct: 0.60 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.65 }, { reps: 5, pct: 0.75 }, { reps: 5, pct: 0.85 }] },
              { label: 'Wk2 (3s)', sets: [{ reps: 3, pct: 0.70 }, { reps: 3, pct: 0.80 }, { reps: 3, pct: 0.90 }] },
              { label: 'Wk3 (1s)', sets: [{ reps: 5, pct: 0.75 }, { reps: 3, pct: 0.85 }, { reps: 1, pct: 0.95 }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }] },
            ],
            baseMax: 365,
          },
        },
        { id: '531_dl_bbb', name: 'Deadlift (BBB 5x10)', category: 'acc', sets: 5, reps: 10, defaultWeight: 185, note: 'Boring But Big. 50-60% TM.' },
        { id: '531_leg_raise', name: 'Hanging Leg Raise', category: 'acc', sets: 5, reps: 15, defaultWeight: 0, note: '' },
        { id: '531_good_morning', name: 'Good Morning', category: 'acc', sets: 3, reps: 10, defaultWeight: 95, note: '' },
      ],
    },
    {
      id: '531_day4',
      name: 'Day 4',
      subtitle: 'OHP Day',
      focus: 'OHP + Shoulder/Back Accessories',
      exercises: [
        {
          id: '531_ohp', name: 'OHP', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 3, pct: 0.60 }],
            weeks: [
              { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.65 }, { reps: 5, pct: 0.75 }, { reps: 5, pct: 0.85 }] },
              { label: 'Wk2 (3s)', sets: [{ reps: 3, pct: 0.70 }, { reps: 3, pct: 0.80 }, { reps: 3, pct: 0.90 }] },
              { label: 'Wk3 (1s)', sets: [{ reps: 5, pct: 0.75 }, { reps: 3, pct: 0.85 }, { reps: 1, pct: 0.95 }] },
              { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }] },
            ],
            baseMax: 155,
          },
        },
        { id: '531_ohp_bbb', name: 'OHP (BBB 5x10)', category: 'acc', sets: 5, reps: 10, defaultWeight: 80, note: 'Boring But Big. 50-60% TM.' },
        { id: '531_chinup', name: 'Chin-ups', category: 'acc', sets: 5, reps: 10, defaultWeight: 0, note: '' },
        { id: '531_face_pull', name: 'Face Pull', category: 'acc', sets: 5, reps: 15, defaultWeight: 0, note: '' },
      ],
    },
  ],
}

const FIVE_THREE_ONE_WAVE_WEEKS = [
  { label: 'Wk1 (5s)', sets: [{ reps: 5, pct: 0.65 }, { reps: 5, pct: 0.75 }, { reps: 5, pct: 0.85 }] },
  { label: 'Wk2 (3s)', sets: [{ reps: 3, pct: 0.70 }, { reps: 3, pct: 0.80 }, { reps: 3, pct: 0.90 }] },
  { label: 'Wk3 (1s)', sets: [{ reps: 5, pct: 0.75 }, { reps: 3, pct: 0.85 }, { reps: 1, pct: 0.95 }] },
  { label: 'Wk4 (deload)', sets: [{ reps: 5, pct: 0.40 }, { reps: 5, pct: 0.50 }, { reps: 5, pct: 0.60 }] },
]

const FIVE_THREE_ONE_WARMUP = [
  { reps: 5, pct: 0.40 },
  { reps: 5, pct: 0.50 },
  { reps: 3, pct: 0.60 },
]

/**
 * 5/3/1 Athletic template.
 * 4 days/week: Squat, Bench, Deadlift, OHP with 5/3/1 wave progression
 * and athletic accessories (jumps, single-leg, rows, supersets).
 */
export const ATHLETIC_TEMPLATE: ProgramTemplate = {
  id: ATHLETIC_ID,
  name: '5/3/1 Athletic',
  author: 'Forge',
  description: '30–45 min · Four days using Wendler’s 5/3/1. Three 4-week blocks, optional jumps and gym/home swaps. Starting TMs (lb): squat 280, bench 220, deadlift 290, OHP 125. Adjust before lifting.',
  days: [
    {
      id: 'athletic_day1',
      name: 'Day 1',
      subtitle: 'Squat Day',
      focus: 'Squat + Lower',
      exercises: [
        { id: 'box_jump', name: 'Box Jump', category: 'tech', sets: 3, reps: 3, defaultWeight: 0, note: 'Low box, step down. Jump only if pain-free.' },
        {
          id: 'squat', name: 'Back Squat', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: FIVE_THREE_ONE_WARMUP,
            weeks: FIVE_THREE_ONE_WAVE_WEEKS,
            baseMax: 280,
          },
        },
        { id: 'pistol', name: 'Pistol Squat', category: 'acc', sets: 2, reps: 5, defaultWeight: 0, note: 'Assisted, comfortable ROM. 5 reps per leg.' },
        { id: 'step_up', name: 'Step-Up', category: 'acc', sets: 2, reps: 5, defaultWeight: 0, note: 'Comfortable box height. 5 reps per leg.' },
        { id: 'leg_curl', name: 'Leg Curl', category: 'acc', sets: 3, reps: 12, defaultWeight: 0, note: 'Controlled tempo.' },
        { id: 'rdl', name: 'Romanian Deadlift', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: 'Barbell. Hinge at hips, slight knee bend.' },
        { id: 'band_walk', name: 'Band Walk', category: 'acc', sets: 2, reps: 12, defaultWeight: 0, note: 'Keep tension on band. 12 reps per side.' },
      ],
    },
    {
      id: 'athletic_day2',
      name: 'Day 2',
      subtitle: 'Bench Day',
      focus: 'Bench Press + Push',
      exercises: [
        {
          id: 'bench', name: 'Bench Press', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: FIVE_THREE_ONE_WARMUP,
            weeks: FIVE_THREE_ONE_WAVE_WEEKS,
            baseMax: 220,
          },
        },
        { id: 'dips', name: 'Dips', category: 'acc', sets: 3, reps: 6, defaultWeight: 0, note: '6-10 reps. BW or added weight, slight forward lean.' },
        { id: 'incline_db', name: 'Incline DB Press', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: '8-12 reps. Control the descent.' },
        { id: 'cable_fly', name: 'Cable Fly', category: 'acc', sets: 2, reps: 12, defaultWeight: 0, note: '12-15 reps. Optional finisher. Squeeze at center.' },
        { id: 'push_up', name: 'Push-Up', category: 'acc', sets: 2, reps: 12, defaultWeight: 0, note: '12-15 reps. Full ROM, maintain rigid plank.' },
      ],
    },
    {
      id: 'athletic_day3',
      name: 'Day 3',
      subtitle: 'Deadlift Day',
      focus: 'Deadlift + Pull',
      exercises: [
        { id: 'broad_jump', name: 'Broad Jump', category: 'tech', sets: 3, reps: 3, defaultWeight: 0, note: 'Submaximal effort, stick landing. Jump only if pain-free.' },
        {
          id: 'deadlift', name: 'Deadlift', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: FIVE_THREE_ONE_WARMUP,
            weeks: FIVE_THREE_ONE_WAVE_WEEKS,
            baseMax: 290,
          },
        },
        { id: 'lat_pulldown', name: 'Lat Pulldown', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: '8-12 reps. Pull to upper chest, squeeze lats.' },
        { id: 'pull_up', name: 'Pull-Up', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: '8-12 reps. Full hang to chin over bar.' },
        { id: 'chest_row', name: 'Chest-Supported Row', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: '8-12 reps. Squeeze shoulder blades.' },
        { id: 'db_row', name: 'Dumbbell Row', category: 'acc', sets: 3, reps: 8, defaultWeight: 0, note: '8-12 reps per side. Flat back, pull to hip.' },
        { id: 'face_pull', name: 'Face Pull', category: 'acc', sets: 2, reps: 15, defaultWeight: 0, note: '2x15. External rotation, pull to eye level.' },
        { id: 'band_pull', name: 'Band Pull-Apart', category: 'acc', sets: 2, reps: 15, defaultWeight: 0, note: '2x15. Straight arms, squeeze upper back.' },
      ],
    },
    {
      id: 'athletic_day4',
      name: 'Day 4',
      subtitle: 'OHP Day',
      focus: 'OHP + Arms',
      exercises: [
        {
          id: 'ohp', name: 'OHP', category: 'absolute', sets: 0, reps: 0, defaultWeight: 0, note: '', isWave: true,
          wave: {
            warmup: FIVE_THREE_ONE_WARMUP,
            weeks: FIVE_THREE_ONE_WAVE_WEEKS,
            baseMax: 125,
          },
        },
        { id: 'landmine_rotation', name: 'Landmine Rotation', category: 'acc', sets: 3, reps: 6, defaultWeight: 0, note: 'Pivot hips and feet, brace core.' },
        { id: 'lateral_raise', name: 'Lateral Raise', category: 'ss', sets: 3, reps: 12, defaultWeight: 0, note: '12-15 reps. Paired with DB Curl. Lead with elbows.' },
        { id: 'db_curl', name: 'Dumbbell Curl', category: 'ss', sets: 2, reps: 12, defaultWeight: 0, note: 'Paired with lateral raises. Supinate at top.' },
        { id: 'hammer_curl', name: 'Hammer Curl', category: 'acc', sets: 2, reps: 12, defaultWeight: 0, note: 'Neutral grip, controlled tempo.' },
      ],
    },
  ],
}
