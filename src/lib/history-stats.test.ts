import { describe, it, expect, vi } from 'vitest'
import {
  addRollingAverage,
  e1rmChangeFromPreviousBlock,
  mergeLiftSeries,
  runSuffix,
  createLatestRequest,
  bodyWeightSummary,
  preferredHistoryExercise,
  type E1rmDataPoint,
  type AllLiftsData,
} from './history-stats'

function point(blockNum: number, weekIndex: number, e1rm: number, startedAt?: string): E1rmDataPoint {
  return { label: `B${blockNum} W${weekIndex + 1}`, e1rm, blockNum, weekIndex, cycle: 0, startedAt }
}

describe('addRollingAverage', () => {
  it('returns empty for empty input', () => {
    expect(addRollingAverage([])).toEqual([])
  })

  it('averages each point with the points before it', () => {
    const result = addRollingAverage([point(1, 0, 100), point(1, 1, 200), point(1, 2, 300)])
    expect(result.map((p) => p.rollingAvg)).toEqual([100, 150, 200])
  })

  it('preserves the original point fields', () => {
    const result = addRollingAverage([point(2, 1, 150)])
    expect(result[0]).toMatchObject({ label: 'B2 W2', e1rm: 150, blockNum: 2, weekIndex: 1 })
  })
})

describe('e1rmChangeFromPreviousBlock', () => {
  it('compares a rollback generation with the earlier run of the same block', () => {
    expect(e1rmChangeFromPreviousBlock([
      { ...point(2, 0, 180), cycle: 0 },
      { ...point(2, 1, 190), cycle: 0 },
      { ...point(2, 0, 170), cycle: 1 },
      { ...point(2, 1, 175), cycle: 1 },
    ])).toBe(-15)
  })
  it('returns 0 with fewer than 2 points', () => {
    expect(e1rmChangeFromPreviousBlock([])).toBe(0)
    expect(e1rmChangeFromPreviousBlock([point(1, 0, 100)])).toBe(0)
  })

  it('returns 0 when all points are in the current block', () => {
    expect(e1rmChangeFromPreviousBlock([point(1, 0, 100), point(1, 1, 110)])).toBe(0)
  })

  it('computes change vs best of earlier blocks', () => {
    const points = [point(1, 0, 100), point(1, 1, 110), point(2, 0, 120)]
    expect(e1rmChangeFromPreviousBlock(points)).toBe(10)
  })

  it('uses chronological position, not block number (imported PWA data)', () => {
    // Imported sessions carry synthetic high block_nums but are chronologically older
    const points = [point(18, 0, 150), point(18, 1, 155), point(1, 0, 160)]
    expect(e1rmChangeFromPreviousBlock(points)).toBe(5)
  })

  it('only treats the trailing run of the current block as current', () => {
    const points = [point(2, 0, 100), point(1, 0, 140), point(1, 1, 150)]
    expect(e1rmChangeFromPreviousBlock(points)).toBe(50)
  })
})

describe('latest history request', () => {
  it('selects a custom exercise when the program has no main lifts and preserves selection', () => {
    const rows = [{ id: 'row', name: 'Cable Row', exerciseKey: 'custom', lastLogged: '' }]
    expect(preferredHistoryExercise(rows, null)).toBe('row')
    expect(preferredHistoryExercise(rows, 'row')).toBe('row')
    expect(preferredHistoryExercise([], null)).toBeNull()
  })
  it('prefers renamed main lift keys over conflicting names and chooses the latest duplicate', () => {
    expect(preferredHistoryExercise([
      { id: 'name', name: 'Bench Press', exerciseKey: 'custom', lastLogged: '2026-07-01' },
      { id: 'old', name: 'Renamed bench', exerciseKey: 'bench', lastLogged: '2026-01-01' },
      { id: 'new', name: 'Competition bench', exerciseKey: 'bench', lastLogged: '2026-06-01' },
    ], null)).toBe('new')
  })
  it('rejects old success and failure after a new selection and invalidation', async () => {
    const requests = createLatestRequest()
    let finish!: () => void
    const first = requests.begin()
    const pending = new Promise<void>((resolve) => { finish = resolve })
      .then(() => first.isCurrent())
    const second = requests.begin()
    finish()
    expect(await pending).toBe(false)
    expect(second.isCurrent()).toBe(true)
    requests.invalidate()
    expect(second.isCurrent()).toBe(false)
  })
})

describe('body weight units', () => {
  const entries = [
    { weight: 100, unit: 'kg', loggedAt: '2026-06-01' },
    { weight: 220.462262, unit: 'lb', loggedAt: '2026-04-01' },
  ]
  it('normalizes mixed units before averages, extrema and 30-day change', () => {
    const result = bodyWeightSummary(entries, 'kg', new Date('2026-06-01T12:00:00Z'))
    expect(result.stats).toEqual({ current: 100, heaviest: 100, lightest: 100, change30d: 0 })
    expect(result.chartData.map((p) => p.rollingAvg)).toEqual([100, 100])
    expect(bodyWeightSummary(entries, 'lb').stats?.current).toBe(220.5)
  })
  it('uses the local 30-day boundary even late at night across daylight saving', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    try {
      const result = bodyWeightSummary([
        { weight: 150, unit: 'lb', loggedAt: '2026-03-20' },
        { weight: 145, unit: 'lb', loggedAt: '2026-02-19' },
        { weight: 140, unit: 'lb', loggedAt: '2026-02-18' },
      ], 'lb', new Date('2026-03-21T05:00:00Z'))
      expect(result.stats?.change30d).toBe(10)
    } finally {
      vi.unstubAllEnvs()
    }
  })
  it('handles no measurements', () => {
    expect(bodyWeightSummary([], 'kg')).toEqual({ chartData: [], stats: null })
  })
})

describe('runSuffix', () => {
  it('returns empty string for cycle 0 (existing data, unaffected users)', () => {
    expect(runSuffix(0)).toBe('')
  })

  it('labels the second run as "run 2" for cycle 1', () => {
    expect(runSuffix(1)).toBe(' (run 2)')
  })

  it('labels the third run as "run 3" for cycle 2', () => {
    expect(runSuffix(2)).toBe(' (run 3)')
  })
})

describe('mergeLiftSeries', () => {
  const lift = (liftId: string, data: E1rmDataPoint[]): AllLiftsData => ({
    liftId,
    liftName: liftId,
    color: '#fff',
    data,
  })

  it('returns empty for no data', () => {
    expect(mergeLiftSeries([], 'lb')).toEqual([])
  })

  it('merges points from multiple lifts by label', () => {
    const merged = mergeLiftSeries([
      lift('bench', [point(1, 0, 100, '2026-01-01')]),
      lift('squat', [point(1, 0, 200, '2026-01-01')]),
    ], 'lb')
    expect(merged.length).toBe(1)
    expect(merged[0]).toMatchObject({ label: 'B1 W1', bench: 100, squat: 200 })
  })

  it('converts every overlaid lift to the selected display unit', () => {
    const merged = mergeLiftSeries([
      lift('bench', [point(1, 0, 100)]),
      lift('squat', [point(1, 0, 200)]),
    ], 'kg')
    expect(merged[0]).toMatchObject({ bench: 45.36, squat: 90.72 })
  })

  it('sorts chronologically by startedAt, not by label text', () => {
    // 'B1 W1' sorts before 'B18 W1' alphabetically, but B18 is older imported data
    const merged = mergeLiftSeries([
      lift('bench', [
        point(1, 0, 160, '2026-06-01 10:00:00'),
        point(18, 0, 150, '2024-03-01 10:00:00'),
      ]),
    ], 'lb')
    expect(merged.map((m) => m.label)).toEqual(['B18 W1', 'B1 W1'])
  })

  it('breaks equal-timestamp ties deterministically by block/week/cycle', () => {
    const merged = mergeLiftSeries([
      lift('bench', [
        { ...point(2, 0, 300, '2026-06-01 10:00:00'), label: 'B2 W1' },
        { ...point(18, 0, 100, '2026-06-01 10:00:00'), label: 'B18 W1' },
        { ...point(1, 0, 200, '2026-06-01 10:00:00'), label: 'B1 W1' },
      ]),
    ], 'lb')
    expect(merged.map((m) => m.label)).toEqual(['B1 W1', 'B2 W1', 'B18 W1'])
  })

  it('orders equal timestamps by cycle after block and week', () => {
    const merged = mergeLiftSeries([
      lift('bench', [
        { ...point(2, 1, 300, '2026-06-01 10:00:00'), cycle: 1, label: 'B2 W2 (run 2)' },
        { ...point(2, 1, 200, '2026-06-01 10:00:00'), cycle: 0, label: 'B2 W2' },
      ]),
    ], 'lb')
    expect(merged.map((m) => m.label)).toEqual(['B2 W2', 'B2 W2 (run 2)'])
  })

  it('keeps the earliest startedAt when lifts disagree on a label', () => {
    const merged = mergeLiftSeries([
      lift('bench', [point(1, 0, 100, '2026-02-01')]),
      lift('squat', [point(1, 0, 200, '2026-01-01'), point(1, 1, 210, '2026-01-08')]),
    ], 'lb')
    expect(merged.map((m) => m.label)).toEqual(['B1 W1', 'B1 W2'])
  })
})
