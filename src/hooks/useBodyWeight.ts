import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { v4 as uuid } from 'uuid'
import { getDb, withWriteLock } from '../lib/db'
import { useSettingsStore } from '../store/settingsStore'
import type { UnitSystem } from '../store/settingsStore'
import { bodyWeightSummary, createLatestRequest } from '../lib/history-stats'

export interface BodyWeightEntry {
  id: string
  weight: number
  unit: string
  loggedAt: string
}

interface BwRow {
  id: string
  weight: number
  unit: string
  logged_at: string
}

export function useBodyWeight() {
  const [history, setHistory] = useState<BodyWeightEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requests = useRef(createLatestRequest())
  const unit = useSettingsStore((s) => s.raw.unit_system === 'kg' ? 'kg' : 'lb')

  const loadHistory = useCallback(async () => {
    const request = requests.current.begin()
    setLoading(true)
    setError(null)
    try {
      const db = await getDb()
      const rows = await db.select<BwRow[]>(
        `SELECT id, weight, unit, logged_at FROM body_weight_log ORDER BY logged_at DESC`,
      )
      if (request.isCurrent()) setHistory(
        rows.map((r) => ({
          id: r.id,
          weight: r.weight,
          unit: r.unit,
          loggedAt: r.logged_at,
        })),
      )
    } catch (err) {
      if (request.isCurrent()) setError(err instanceof Error ? err.message : 'Unable to load body weight')
    } finally {
      if (request.isCurrent()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadHistory()
    return () => requests.current.invalidate()
  }, [loadHistory])

  const logWeight = useCallback(
    async (weight: number, unit: UnitSystem) => {
      setError(null)
      try {
        if (!Number.isFinite(weight) || weight <= 0) throw new Error('Enter a positive body weight')
        await withWriteLock(async () => {
          const db = await getDb()
          const today = new Date().toISOString().split('T')[0]
          await db.execute(
            `INSERT OR REPLACE INTO body_weight_log (id, weight, unit, logged_at) VALUES (?, ?, ?, ?)`,
            [uuid(), weight, unit, today],
          )
          // Settings use canonical pounds; measurement rows preserve input units.
          const lbValue = unit === 'kg' ? weight / 0.45359237 : weight
          await db.execute(
            `INSERT OR REPLACE INTO user_settings (key, value) VALUES ('body_weight', ?)`,
            [String(lbValue)],
          )
          useSettingsStore.getState().updateSetting('body_weight', String(lbValue))
        })
        await loadHistory()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save body weight')
        throw err
      }
    },
    [loadHistory],
  )

  const latest = useMemo(() => (history.length > 0 ? history[0] : null), [history])

  const { chartData, stats: bwStats } = useMemo(() => bodyWeightSummary(history, unit), [history, unit])

  return {
    history,
    latest,
    loading,
    error,
    unit,
    logWeight,
    chartData,
    bwStats,
    reload: loadHistory,
  }
}
