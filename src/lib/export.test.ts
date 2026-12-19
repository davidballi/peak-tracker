import { describe, it, expect, vi, beforeEach } from 'vitest'

const selectMock = vi.fn()

vi.mock('./db', () => ({
  getDb: async () => ({ select: selectMock, execute: vi.fn() }),
}))

import { buildCsvString, buildJsonBackup } from './export'

beforeEach(() => {
  selectMock.mockReset()
})

describe('JSON backup', () => {
  it('preserves metadata that resolves workout UUIDs and original body weight units', async () => {
    selectMock.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM programs')) return [{ id: 'p', name: 'Custom program', cycle: 2 }]
      if (sql.includes('FROM days')) return [{ id: 'd', program_id: 'p', name: 'Pull' }]
      if (sql.includes('FROM exercises')) return [{ id: 'e', day_id: 'd', name: 'Custom row', archived_at: '2026-01-01' }]
      if (sql.includes('FROM workout_logs')) return [{ id: 'w', day_id: 'd', cycle: 2 }]
      if (sql.includes('FROM set_logs')) return [{ id: 's', exercise_id: 'e', weight: 50, reps: 8 }]
      if (sql.includes('FROM body_weight_log')) return [{ id: 'bw', weight: 80, unit: 'kg', logged_at: '2026-01-01' }]
      return []
    })
    const backup = JSON.parse(await buildJsonBackup('p'))
    expect(backup.program).toMatchObject({ id: 'p', name: 'Custom program', cycle: 2 })
    expect(backup.days.find((d: { id: string }) => d.id === backup.workouts[0].day_id).name).toBe('Pull')
    expect(backup.exercises.find((e: { id: string }) => e.id === backup.workouts[0].sets[0].exercise_id).name).toBe('Custom row')
    expect(backup.bodyWeight).toEqual([{ id: 'bw', weight: 80, unit: 'kg', logged_at: '2026-01-01' }])
  })

  it('rejects failed backups instead of exporting partial data', async () => {
    selectMock.mockRejectedValue(new Error('Database unavailable'))
    await expect(buildJsonBackup('p')).rejects.toThrow('Database unavailable')
  })
})

describe('buildCsvString', () => {
  it('orders rows chronologically by started_at, not block_num', async () => {
    selectMock.mockResolvedValueOnce([])
    await buildCsvString('prog-1')

    const [sql, params] = selectMock.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('ORDER BY wl.started_at')
    expect(sql).not.toContain('ORDER BY wl.block_num')
    expect(params).toEqual(['prog-1'])
  })

  it('formats rows as CSV with computed e1rm and escaped fields', async () => {
    selectMock.mockResolvedValueOnce([
      {
        started_at: '2026-01-05 10:00:00',
        block_num: 1,
        week_index: 0,
        cycle: 0,
        day_name: 'Day A',
        exercise_name: 'Bench, Press',
        set_index: 0,
        weight: 100,
        reps: 5,
      },
    ])
    const csv = await buildCsvString('prog-1')
    const lines = csv.split('\n')
    expect(lines[0]).toBe('date,block,week,cycle,day,exercise,set,weight,reps,e1rm')
    expect(lines[1]).toBe('2026-01-05,1,1,0,Day A,"Bench, Press",1,100,5,117')
  })

  it('includes the cycle for a re-run block session', async () => {
    selectMock.mockResolvedValueOnce([
      {
        started_at: '2026-02-10 10:00:00',
        block_num: 42,
        week_index: 1,
        cycle: 1,
        day_name: 'Day B',
        exercise_name: 'Squat',
        set_index: 0,
        weight: 225,
        reps: 5,
      },
    ])
    const csv = await buildCsvString('prog-1')
    const lines = csv.split('\n')
    expect(lines[1]).toBe('2026-02-10,42,2,1,Day B,Squat,1,225,5,263')
  })
})
