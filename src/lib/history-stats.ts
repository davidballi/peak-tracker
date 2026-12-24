import { MAIN_LIFTS } from './constants'
import { convertWeight, type WeightUnit } from './calc'
import { findMainLiftExerciseId, type HistoryExercise } from './main-lifts'
import { displayWeight } from './units'

export function preferredHistoryExercise(
  exercises: HistoryExercise[],
  selectedId: string | null,
): string | null {
  if (exercises.some((e) => e.id === selectedId)) return selectedId
  for (const lift of MAIN_LIFTS) {
    const id = findMainLiftExerciseId(exercises, lift)
    if (id !== null) return id
  }
  return exercises[0]?.id ?? null
}

export interface E1rmDataPoint {
  label: string
  e1rm: number
  rollingAvg?: number
  blockNum: number
  weekIndex: number
  cycle: number
  startedAt?: string
}

export interface AllLiftsData {
  liftId: string
  liftName: string
  color: string
  data: E1rmDataPoint[]
}

// ~180 days at 1 data point per block/week (~7 days each)
const ROLLING_WINDOW = 26

/**
 * Label suffix that disambiguates a re-run of a block (cycle > 0) from its
 * original run, e.g. cycle 1 -> ' (run 2)'. Cycle-0 data (the common case,
 * and all pre-rollback history) gets no suffix so existing labels/charts
 * are unchanged.
 */
export function runSuffix(cycle: number): string {
  return cycle > 0 ? ` (run ${cycle + 1})` : ''
}

export function addRollingAverage(points: E1rmDataPoint[]): E1rmDataPoint[] {
  return points.map((point, i) => {
    const start = Math.max(0, i - ROLLING_WINDOW + 1)
    const window = points.slice(start, i + 1)
    const avg = window.reduce((sum, p) => sum + p.e1rm, 0) / window.length
    return { ...point, rollingAvg: Math.round(avg) }
  })
}

/**
 * Change from the previous block, given chronologically ordered points.
 * Imported PWA data carries synthetic high block_nums, so "previous block"
 * means everything before the trailing run of the latest block — determined
 * by position, never by comparing block_num values.
 */
export function e1rmChangeFromPreviousBlock(points: E1rmDataPoint[]): number {
  if (points.length < 2) return 0
  const current = points[points.length - 1]
  let boundary = points.length - 1
  while (boundary > 0 && points[boundary - 1].blockNum === current.blockNum
    && (points[boundary - 1].cycle ?? 0) === (current.cycle ?? 0)) {
    boundary--
  }
  if (boundary === 0) return 0
  const prevBest = points
    .slice(0, boundary)
    .reduce((max, p) => Math.max(max, p.e1rm), 0)
  return current.e1rm - prevBest
}

/** Tokens guard success, error and finally paths equally, including unmounts. */
export function createLatestRequest() {
  let generation = 0
  return {
    begin() {
      const id = ++generation
      return { isCurrent: () => id === generation }
    },
    invalidate() { generation++ },
  }
}

export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function bodyWeightSummary(
  entries: { weight: number; unit: string; loggedAt: string }[],
  unit: WeightUnit,
  now = new Date(),
) {
  const round = (value: number) => Math.round(value * 10) / 10
  const history = entries.map((entry) => ({
    ...entry,
    weight: convertWeight(entry.weight, entry.unit === 'kg' ? 'kg' : 'lb', unit),
  })).sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
  const chronological = [...history].reverse()
  const chartData = chronological.map((entry, i) => {
    const window = chronological.slice(Math.max(0, i - 6), i + 1)
    return {
      label: entry.loggedAt,
      weight: round(entry.weight),
      rollingAvg: round(window.reduce((sum, e) => sum + e.weight, 0) / window.length),
    }
  })
  if (!history.length) return { chartData, stats: null }
  const cutoff = localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30))
  const older = history.find((e) => e.loggedAt <= cutoff)
  return { chartData, stats: {
    current: round(history[0].weight),
    heaviest: round(Math.max(...history.map((e) => e.weight))),
    lightest: round(Math.min(...history.map((e) => e.weight))),
    change30d: older ? round(history[0].weight - older.weight) : 0,
  } }
}

interface MergedBucket {
  startedAt: string
  blockNum: number
  weekIndex: number
  cycle: number
  values: Record<string, number>
}

export type MergedLiftPoint = { label: string; startedAt: string } & Record<string, number | string>

/**
 * Merge per-lift series into one Recharts dataset keyed by label, ordered by
 * each label's earliest startedAt. Label-text ordering would put imported
 * high-block labels (B18 W1) after newer real ones (B2 W1). Equal timestamps
 * use the structured block/week/cycle fields so imported rows are stable.
 */
export function mergeLiftSeries(data: AllLiftsData[], unit: WeightUnit): MergedLiftPoint[] {
  const merged = new Map<string, MergedBucket>()
  for (const lift of data) {
    for (const point of lift.data) {
      const startedAt = point.startedAt ?? ''
      const value = displayWeight(point.e1rm, unit)
      const existing = merged.get(point.label)
      if (existing) {
        existing.values[lift.liftId] = value
        if (startedAt && (!existing.startedAt || startedAt < existing.startedAt)) {
          existing.startedAt = startedAt
          existing.blockNum = point.blockNum
          existing.weekIndex = point.weekIndex
          existing.cycle = point.cycle
        }
      } else {
        merged.set(point.label, {
          startedAt,
          blockNum: point.blockNum,
          weekIndex: point.weekIndex,
          cycle: point.cycle,
          values: { [lift.liftId]: value },
        })
      }
    }
  }
  return Array.from(merged.entries())
    .sort(([, a], [, b]) => a.startedAt.localeCompare(b.startedAt)
      || a.blockNum - b.blockNum
      || a.weekIndex - b.weekIndex
      || a.cycle - b.cycle)
    .map(([label, m]) => ({ label, startedAt: m.startedAt, ...m.values }))
}
