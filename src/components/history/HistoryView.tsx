import { useEffect, useState, useMemo, useRef } from 'react'
import { preferredHistoryExercise } from '../../lib/history-stats'
import { getDb } from '../../lib/db'
import { findMainLiftExerciseId, loadHistoryExercises, type HistoryExercise } from '../../lib/main-lifts'
import { useHistory } from '../../hooks/useHistory'
import { useBodyWeight } from '../../hooks/useBodyWeight'
import { MAIN_LIFTS } from '../../lib/constants'
import { ATHLETIC_ID, movement } from '../../lib/athletic'
import { useAppStore } from '../../store/appStore'
import { StatCards } from './StatCards'
import { E1rmChart } from './E1rmChart'
import { VolumeChart } from './VolumeChart'
import { AllLiftsOverlay } from './AllLiftsOverlay'
import { SetLogList } from './SetLogList'
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer } from 'recharts'

interface HistoryViewProps {
  programId: string
  sourceTemplateId?: string | null
}

export function HistoryView({ programId, sourceTemplateId }: HistoryViewProps) {
  const [exercises, setExercises] = useState<HistoryExercise[]>([])
  const [showOverlay, setShowOverlay] = useState(false)
  const [showBodyWeight, setShowBodyWeight] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const selection = useRef<string | null>(null)
  const dataVersion = useAppStore((s) => s.dataVersion)
  const { chartData: bwChartData, bwStats, loading: bwLoading, error: bwError, unit: bwUnit, reload: reloadBw } = useBodyWeight()
  const {
    selectedExerciseId,
    e1rmData,
    volumeData,
    setLogHistory,
    stats,
    allLiftsData,
    loading,
    error,
    overlayLoading,
    overlayError,
    loadExerciseHistory,
    loadAllLiftsOverlay,
    deleteSetLog,
  } = useHistory(programId)
  const selected = exercises.find(e => e.id === selectedExerciseId)
  const mode = sourceTemplateId === ATHLETIC_ID && selected ? movement(selected.exerciseKey) : undefined

  // Load exercise list
  useEffect(() => {
    selection.current = null
    setExercises([])
    setShowOverlay(false)
  }, [programId])

  useEffect(() => {
    let cancelled = false
    setListLoading(true)
    setListError(null)
    async function load() {
      try {
        const db = await getDb()
        const options = await loadHistoryExercises(db, programId)
        if (cancelled) return
        setExercises(options)
        const id = preferredHistoryExercise(options, selection.current)
        selection.current = id
        if (id) void loadExerciseHistory(id)
      } catch (err) {
        if (!cancelled) setListError(err instanceof Error ? err.message : 'Unable to load exercises')
      } finally {
        if (!cancelled) setListLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [programId, loadExerciseHistory, dataVersion, retry])

  // Get color for selected exercise
  const selectedColor = useMemo(() => {
    if (!selectedExerciseId) return '#f5a623'
    const ex = exercises.find((e) => e.id === selectedExerciseId)
    if (!ex) return '#f5a623'
    const mainLift = MAIN_LIFTS.find((ml) => ex.exerciseKey === ml.id)
      ?? MAIN_LIFTS.find((ml) => ml.name === ex.name)
    return mainLift?.color ?? '#f5a623'
  }, [selectedExerciseId, exercises])

  const mainLiftExercises = useMemo(() => MAIN_LIFTS.map((lift) => ({
    ...lift,
    exerciseId: findMainLiftExerciseId(exercises, lift),
  })).filter((lift) => lift.exerciseId !== null), [exercises])

  return (
    <div className="px-4 py-4">
      <div className="text-xs font-semibold text-accent mb-3">LIFT HISTORY</div>

      {/* Main lift tabs */}
      {(
        <div className="flex gap-1 mb-3 flex-wrap">
          {mainLiftExercises.map((ml) => (
            <button
              key={ml.id}
              onClick={() => {
                if (ml.exerciseId) {
                  selection.current = ml.exerciseId
                  loadExerciseHistory(ml.exerciseId)
                  setShowOverlay(false)
                  setShowBodyWeight(false)
                }
              }}
              className={`min-h-[44px] min-w-[44px] px-2.5 py-1 rounded-md text-[17px] border-none cursor-pointer transition-colors ${
                !showOverlay && !showBodyWeight && selectedExerciseId === ml.exerciseId
                  ? 'bg-accent text-bg font-bold'
                  : 'bg-border text-muted hover:text-bright active:text-bright'
              }`}
            >
              {ml.name}
            </button>
          ))}
          <button
            onClick={() => {
              setShowOverlay(true)
              setShowBodyWeight(false)
              loadAllLiftsOverlay()
            }}
            className={`min-h-[44px] min-w-[44px] px-2.5 py-1 rounded-md text-[17px] border-none cursor-pointer transition-colors ${
              showOverlay ? 'bg-accent text-bg font-bold' : 'bg-border text-muted hover:text-bright active:text-bright'
            }`}
          >
            All Lifts
          </button>
          <button
            onClick={() => {
              setShowOverlay(false)
              setShowBodyWeight(true)
              reloadBw()
            }}
            className={`min-h-[44px] min-w-[44px] px-2.5 py-1 rounded-md text-[17px] border-none cursor-pointer transition-colors ${
              showBodyWeight ? 'bg-accent text-bg font-bold' : 'bg-border text-muted hover:text-bright active:text-bright'
            }`}
          >
            BW
          </button>
        </div>
      )}

      {exercises.length > 0 && (
        <select
          aria-label="History exercise"
          value={selectedExerciseId ?? ''}
          className="w-full min-h-[44px] text-[16px] bg-input text-bright border border-border rounded-md mb-3 px-2"
          onChange={(event) => {
            selection.current = event.target.value
            setShowBodyWeight(false)
            setShowOverlay(false)
            loadExerciseHistory(event.target.value)
          }}
        >
          <option value="" disabled>Select an exercise</option>
          {exercises.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}
        </select>
      )}
      {(showBodyWeight ? bwLoading : showOverlay ? overlayLoading : loading || listLoading) && <div className="text-center py-8 text-muted text-xs">Loading...</div>}
      {(showBodyWeight ? bwError : showOverlay ? overlayError : error || listError) && (
        <div role="alert" className="text-danger text-sm py-3">
          {showBodyWeight ? bwError : showOverlay ? overlayError : error || listError}
          <button
            className="min-h-[44px] min-w-[44px] ml-3 text-accent active:text-bright"
            onClick={() => {
              if (showBodyWeight) void reloadBw()
              else if (showOverlay) void loadAllLiftsOverlay()
              else setRetry((value) => value + 1)
            }}
          >Retry</button>
        </div>
      )}

      {!bwLoading && !bwError && showBodyWeight && (
        <>
          <div className="text-xs text-muted mb-2">Body weight ({bwUnit})</div>
          {bwStats && (
            <div className="grid grid-cols-2 gap-2 mb-4">
              <div className="bg-card border border-border rounded-lg p-3">
                <div className="text-[11px] text-muted uppercase">Current</div>
                <div className="text-[20px] font-bold text-bright font-mono">{bwStats.current}</div>
              </div>
              <div className="bg-card border border-border rounded-lg p-3">
                <div className="text-[11px] text-muted uppercase">30d Change</div>
                <div className={`text-[20px] font-bold font-mono ${bwStats.change30d > 0 ? 'text-danger' : bwStats.change30d < 0 ? 'text-success' : 'text-muted'}`}>
                  {bwStats.change30d > 0 ? '+' : ''}{bwStats.change30d}
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-3">
                <div className="text-[11px] text-muted uppercase">Heaviest</div>
                <div className="text-[20px] font-bold text-bright font-mono">{bwStats.heaviest}</div>
              </div>
              <div className="bg-card border border-border rounded-lg p-3">
                <div className="text-[11px] text-muted uppercase">Lightest</div>
                <div className="text-[20px] font-bold text-bright font-mono">{bwStats.lightest}</div>
              </div>
            </div>
          )}
          {bwChartData.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-3 mb-4">
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={bwChartData}>
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#8b949e' }} />
                  <YAxis domain={['dataMin - 5', 'dataMax + 5']} tick={{ fontSize: 10, fill: '#8b949e' }} />
                  <Line type="monotone" dataKey="weight" stroke="#f5a623" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="rollingAvg" stroke="#636e72" dot={false} strokeWidth={1} strokeDasharray="4 4" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {bwChartData.length === 0 && !bwStats && (
            <div className="text-center py-8 text-faint text-xs">
              No body weight data yet. Log your weight in Settings.
            </div>
          )}
        </>
      )}

      {!overlayLoading && !overlayError && !showBodyWeight && showOverlay && <AllLiftsOverlay data={allLiftsData} />}

      {!loading && !showBodyWeight && !showOverlay && stats && (
        <>
          {!mode?.bodyweight && !mode?.repsOnly && <>
            <StatCards stats={stats} />
            <E1rmChart data={e1rmData} color={selectedColor} />
            <VolumeChart data={volumeData} />
          </>}
          <SetLogList entries={setLogHistory} mode={mode} onDelete={deleteSetLog} />
        </>
      )}

      {!loading && !listLoading && !error && !listError && !showBodyWeight && !showOverlay && !stats && (
        <div className="text-center py-8 text-faint text-xs">
          Select an exercise to view history.
        </div>
      )}
    </div>
  )
}
