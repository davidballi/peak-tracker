import { useState, useEffect, useCallback, useRef } from 'react'
import { getDb } from '../../lib/db'
import { estimatedOneRepMax, bwMultiple } from '../../lib/calc'
import { MAIN_LIFTS } from '../../lib/constants'
import { findMainLiftExerciseId, loadHistoryExercises } from '../../lib/main-lifts'
import { displayWeight, useWeightUnit } from '../../lib/units'
import { useAppStore } from '../../store/appStore'
import { useSettings } from '../../hooks/useSettings'
import { flushWorkoutWrites } from '../../hooks/useWorkoutLog'
import { createLatestRequest } from '../../lib/history-stats'

interface DashboardViewProps {
  programId: string
  programName: string
  blockNum: number
  currentWeek: number
}

interface LiftPr {
  name: string
  color: string
  bestE1rm: number
}

export function DashboardView({ programId, programName, blockNum, currentWeek }: DashboardViewProps) {
  const [liftPrs, setLiftPrs] = useState<LiftPr[]>([])
  const [totalSessions, setTotalSessions] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requests = useRef(createLatestRequest())
  const setCurrentView = useAppStore((s) => s.setCurrentView)
  const { settings } = useSettings()
  const unit = useWeightUnit()

  const loadDashboard = useCallback(async () => {
    const request = requests.current.begin()
    setLoading(true)
    setError(null)
    try {
      await flushWorkoutWrites().catch(() => {})
      const db = await getDb()

      const sessions = await db.select<Array<{ cnt: number }>>(
        `SELECT COUNT(DISTINCT wl.id) AS cnt
         FROM workout_logs wl
         JOIN set_logs sl ON sl.workout_log_id = wl.id
         WHERE wl.program_id = ? AND sl.is_completed = 1`,
        [programId],
      )
      if (!request.isCurrent()) return
      setTotalSessions(sessions[0]?.cnt ?? 0)

      const prs: LiftPr[] = []
      const exercises = await loadHistoryExercises(db, programId)
      for (const lift of MAIN_LIFTS) {
        const exerciseId = findMainLiftExerciseId(exercises, lift)
        if (!exerciseId) continue

        const rows = await db.select<Array<{ weight: number; reps: number }>>(
          `SELECT sl.weight, sl.reps FROM set_logs sl
           JOIN workout_logs wl ON sl.workout_log_id = wl.id
           WHERE sl.exercise_id = ? AND wl.program_id = ?
             AND sl.is_completed = 1 AND sl.weight > 0 AND sl.reps > 0
           ORDER BY wl.started_at, wl.block_num, wl.week_index, wl.cycle, sl.set_index`,
          [exerciseId, programId],
        )

        let best = 0
        for (const r of rows) {
          const e1rm = estimatedOneRepMax(r.weight, r.reps)
          if (e1rm > best) best = e1rm
        }

        if (best > 0) {
          prs.push({ name: lift.name, color: lift.color, bestE1rm: best })
        }
      }
      if (request.isCurrent()) setLiftPrs(prs)
    } catch (err) {
      if (request.isCurrent()) setError(err instanceof Error ? err.message : 'Unable to load dashboard')
    } finally {
      if (request.isCurrent()) setLoading(false)
    }
  }, [programId])

  useEffect(() => {
    void loadDashboard()
    return () => requests.current.invalidate()
  }, [loadDashboard])

  return (
    <div className="px-4 py-4">
      {/* Header */}
      <div className="mb-6">
        <div className="text-[20px] font-bold">
          <span className="text-accent">FORGE</span>
        </div>
        <div className="text-[17px] text-muted mt-1">{programName} · Block {blockNum} · Week {currentWeek + 1}</div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-2 mb-5">
        <button
          onClick={() => setCurrentView('workout')}
          className="p-3 bg-card border border-border-elevated rounded-lg shadow-card cursor-pointer text-left hover:border-accent active:border-accent transition-colors"
        >
          <div className="text-accent mb-1"><svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6.5h0M17.5 6.5h0"/><path d="M2 12h2m16 0h2M6 12H4.5a2.5 2.5 0 0 1 0-5H6m0 5V7m0 5v5.5a2.5 2.5 0 0 0 5 0V12m-5 0h5m0 0h1m0 0h5m-5 0V7m0 5v5.5a2.5 2.5 0 0 1-5 0m10-5h1.5a2.5 2.5 0 0 0 0-5H18m0 5V7"/></svg></div>
          <div className="text-[18px] font-semibold text-bright">Start Workout</div>
          <div className="text-[16px] text-muted">Continue logging</div>
        </button>
        <button
          onClick={() => setCurrentView('history')}
          className="p-3 bg-card border border-border-elevated rounded-lg shadow-card cursor-pointer text-left hover:border-accent active:border-accent transition-colors"
        >
          <div className="text-accent mb-1"><svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg></div>
          <div className="text-[18px] font-semibold text-bright">View History</div>
          <div className="text-[16px] text-muted">Charts & trends</div>
        </button>
      </div>

      {/* Stats */}
      {loading && <div className="text-center py-8 text-muted text-xs">Loading...</div>}

      {error && (
        <div role="alert" className="text-danger text-sm py-3">
          {error}
          <button
            className="min-h-[44px] min-w-[44px] ml-3 text-accent active:text-bright"
            onClick={() => void loadDashboard()}
          >Retry</button>
        </div>
      )}

      {!loading && !error && <div className="mb-5">
        <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">OVERVIEW</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-card border border-border-elevated rounded-lg shadow-card p-3">
            <div className="text-[20px] font-bold text-accent font-mono">{totalSessions}</div>
            <div className="text-[16px] text-muted">Logged Sessions</div>
          </div>
          <div className="bg-card border border-border-elevated rounded-lg shadow-card p-3">
            <div className="text-[20px] font-bold text-bright font-mono">{blockNum}</div>
            <div className="text-[16px] text-muted">Current Block</div>
          </div>
        </div>
      </div>}

      {/* PRs */}
      {!error && liftPrs.length > 0 && (
        <div className="mb-5">
          <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">PERSONAL RECORDS (Est 1RM)</div>
          <div className="space-y-1.5">
            {liftPrs.map((pr) => {
              const bwx = bwMultiple(pr.bestE1rm, settings.bodyWeight)
              return (
                <div key={pr.name} className="flex justify-between items-center p-2.5 bg-card border border-border-elevated rounded-lg shadow-card">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ background: pr.color }} />
                    <span className="text-[18px] text-bright">{pr.name}</span>
                  </div>
                  <span className="text-[19px] font-bold font-mono text-accent">
                    {displayWeight(pr.bestE1rm, unit)} {unit}
                    {bwx !== null && (
                      <span className="text-[14px] font-normal text-muted ml-1.5">
                        ({bwx.toFixed(1)}x BW)
                      </span>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
