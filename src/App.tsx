import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAppStore } from './store/appStore'
import { getDb, withTransaction } from './lib/db'
import { seedIfNeeded, forkTemplate } from './lib/seed'
import { PEAK_STRENGTH_TEMPLATE } from './lib/templates'
import { advanceBlock } from './lib/blocks'
import { useProgram } from './hooks/useProgram'
import { useTrainingMaxes } from './hooks/useTrainingMaxes'
import { BottomNav } from './components/layout/BottomNav'
import { WorkoutView } from './components/workout/WorkoutView'
import { SettingsPage } from './components/settings/SettingsPage'
import { loadSettings, useSettings } from './hooks/useSettings'
import { useSettingsStore } from './store/settingsStore'
import { resetWorkoutSessionCache } from './hooks/useWorkoutLog'
import { RestTimer } from './components/workout/RestTimer'
import { resetAllData } from './lib/reset'
import { HistoryView } from './components/history/HistoryView'
import { ProgramBuilder } from './components/programs/ProgramBuilder'
import { ProgramBrowser } from './components/programs/ProgramBrowser'
import { GoalsView } from './components/goals/GoalsView'
import { DashboardView } from './components/dashboard/DashboardView'
import { WorkoutBuilder } from './components/builder/WorkoutBuilder'

interface TemplateRow {
  id: string
  name: string
  author: string
  description: string
  days_per_week: number
}

export default function App() {
  const { dbReady, setDbReady, activeProgramId, setActiveProgramId } = useAppStore()
  const [loading, setLoading] = useState(true)
  const [templates, setTemplates] = useState<TemplateRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showBuilder, setShowBuilder] = useState(false)

  const initRan = useRef(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (initRan.current) return
    initRan.current = true

    async function init() {
      try {
        await getDb()
        await seedIfNeeded()
        await loadSettings()
        setDbReady(true)

        const db = await getDb()
        const programs = await db.select<Array<{ id: string }>>(
          `SELECT id FROM programs WHERE is_active = 1 LIMIT 1`,
        )
        if (programs.length > 0) {
          setActiveProgramId(programs[0].id)
        }
        setTemplates(await db.select<TemplateRow[]>(
          `SELECT id, name, author, description, days_per_week FROM program_templates`,
        ))
      } catch (err) {
        console.error('Failed to initialize database:', err)
        setError(`Failed to initialize the app: ${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setLoading(false)
      }
    }
    init()
  }, [setDbReady, setActiveProgramId, attempt])

  if (error) {
    return (
      <div role="alert" className="px-4 pt-[calc(24px+env(safe-area-inset-top))] text-danger break-words">
        <p>{error}</p>
        <button className="min-h-[44px] text-accent active:text-bright" onClick={() => {
          initRan.current = false
          setError(null)
          setLoading(true)
          setAttempt(previous => previous + 1)
        }}>Retry</button>
      </div>
    )
  }

  if (loading || !dbReady) {
    return (
      <div className="flex items-center justify-center h-screen bg-bg text-text">
        <div className="text-center">
          <div className="text-accent font-bold text-lg tracking-wider mb-2">FORGE</div>
          <div className="text-muted text-base">Loading...</div>
        </div>
      </div>
    )
  }

  if (!activeProgramId) {
    if (showBuilder) {
      return <WorkoutBuilder onComplete={(id) => { setShowBuilder(false); setActiveProgramId(id) }} onCancel={() => setShowBuilder(false)} />
    }
    return <LandingPage templates={templates} onBuildNew={() => setShowBuilder(true)} />
  }

  return <MainApp key={activeProgramId} programId={activeProgramId} />
}

interface LandingPageProps {
  templates: TemplateRow[]
  onBuildNew: () => void
}

function LandingPage({ templates, onBuildNew }: LandingPageProps) {
  const setActiveProgramId = useAppStore((s) => s.setActiveProgramId)
  const [forking, setForking] = useState(false)
  const [forkError, setForkError] = useState<string | null>(null)

  async function handleFork(templateId: string) {
    setForking(true)
    setForkError(null)
    try {
      const programId = await forkTemplate(templateId)
      setActiveProgramId(programId)
    } catch (err) {
      setForkError(`Could not create program: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setForking(false)
    }
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-bg text-text pt-[env(safe-area-inset-top)] pb-[calc(20px+env(safe-area-inset-bottom))]">
      <div className="max-w-md w-full px-6">
        <div className="text-center mb-10">
          <h1 className="text-2xl font-bold">
            <span className="text-accent">FORGE</span>
          </h1>
          <p className="text-muted text-base mt-2">Build your perfect workout</p>
        </div>

        {/* Build Your Program card */}
        <button
          onClick={onBuildNew}
          disabled={forking}
          className="w-full text-left p-5 bg-card border-2 border-accent rounded-lg shadow-card hover:bg-accent/[0.08] active:bg-accent/[0.08] transition-colors mb-6"
        >
          <div className="flex items-center gap-4">
            <div className="shrink-0">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-accent">
                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
              </svg>
            </div>
            <div>
              <div className="text-accent font-bold text-[18px]">Build Your Program</div>
              <div className="text-muted text-[15px] mt-1">Create a custom program tailored to your goals</div>
            </div>
          </div>
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 mb-6">
          <div className="flex-1 h-px bg-border" />
          <span className="text-faint text-[14px] tracking-wide">or choose a template</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        {/* Template cards */}
        {forkError && <p role="alert" className="mb-3 text-danger">{forkError}</p>}
        <div className="space-y-3">
          {templates.map((t) => (
            <button
              key={t.id}
              onClick={() => handleFork(t.id)}
              disabled={forking}
              className="w-full text-left p-4 bg-card border border-border-elevated rounded-lg shadow-card hover:border-accent active:border-accent transition-colors disabled:opacity-50"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-bright font-semibold text-base">{t.name}</span>
                <span className="text-faint text-[17px]">{t.days_per_week} days/wk</span>
              </div>
              <div className="text-muted text-[17px] mb-1">{t.author}</div>
              <div className="text-dim text-[17px] leading-relaxed">{t.description}</div>
            </button>
          ))}
          {templates.length === 0 && (
            <button
              onClick={() => handleFork(PEAK_STRENGTH_TEMPLATE.id)}
              disabled={forking}
              className="w-full text-left p-4 bg-card border border-border-elevated rounded-lg shadow-card hover:border-accent active:border-accent transition-colors disabled:opacity-50"
            >
              <div className="text-bright font-semibold text-base mb-1">Wave Periodization</div>
              <div className="text-muted text-[17px] mb-1">Forge</div>
              <div className="text-dim text-[17px] leading-relaxed">
                Wave-loaded periodization: 3 working weeks + 1 deload.
              </div>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function MainApp({ programId }: { programId: string }) {
  const { currentView } = useAppStore()
  const setActiveProgramId = useAppStore((s) => s.setActiveProgramId)
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion)
  const { program, loading, error, reload, setCurrentDay, setCurrentWeek, archiveExercise, setDefaultWeight } = useProgram(programId)
  const [showSettings, setShowSettings] = useState(false)
  const { settings } = useSettings()

  useEffect(() => {
    if (settings.theme === 'oled') {
      document.documentElement.classList.add('oled')
    } else {
      document.documentElement.classList.remove('oled')
    }
  }, [settings.theme])
  const [showBrowser, setShowBrowser] = useState(false)
  const [showNewBuilder, setShowNewBuilder] = useState(false)


  const allExercises = useMemo(
    () => (program?.days ?? []).flatMap((d) => d.exercises),
    [program?.days],
  )
  const { getEffectiveMax, reload: reloadMaxes, loading: maxesLoading, error: maxesError } = useTrainingMaxes(allExercises)

  const waveExercises = useMemo(
    () => allExercises.filter((e) => e.isWave),
    [allExercises],
  )

  const handleWeekChange = useCallback(
    async (week: number) => {
      await setCurrentWeek(week)
      await reload()
    },
    [setCurrentWeek, reload],
  )

  const handleAdvance = useCallback(async () => {
    await reload()
    await reloadMaxes()
    bumpDataVersion()
  }, [reload, reloadMaxes, bumpDataVersion])

  const handleAdvanceWeek = useCallback(async () => {
    if (!program) return
    const nextWeek = program.currentWeek + 1
    await withTransaction(async (db) => {
      await db.execute(`UPDATE programs SET current_week = ?, current_day = 0 WHERE id = ?`, [nextWeek, programId])
    })
    await reload()
    bumpDataVersion()
  }, [program, programId, reload, bumpDataVersion])

  const handleAdvanceBlock = useCallback(async () => {
    if (!program) return
    await advanceBlock(programId, program.blockNum, program.cycle)
    await reload()
    await reloadMaxes()
    bumpDataVersion()
  }, [program, programId, reload, reloadMaxes, bumpDataVersion])

  async function handleReset() {
    // Settings replaces the workout rather than covering a live session.
    await resetWorkoutSessionCache(resetAllData)
    useSettingsStore.getState().setRaw({})
    document.documentElement.classList.remove('oled')
    useAppStore.setState({ currentView: 'workout', activeProgramId: null })
  }

  if (!program && error) {
    return (
      <div role="alert" className="px-4 pt-[calc(24px+env(safe-area-inset-top))] text-danger">
        {error}
        <button className="block min-h-[44px] text-accent active:text-bright" onClick={() => void reload().catch(() => {})}>Retry</button>
      </div>
    )
  }

  if (loading || !program) {
    return (
      <div className="flex items-center justify-center h-screen bg-bg text-muted text-base">
        Loading program...
      </div>
    )
  }

  function renderContent() {
    if (!program) return null

    switch (currentView) {
      case 'dashboard':
        return (
          <DashboardView
            programId={programId}
            programName={program.name}
            blockNum={program.blockNum}
            currentWeek={program.currentWeek}
          />
        )

      case 'workout':
        return (
          <WorkoutView
            sourceTemplateId={program.sourceTemplateId}
            programId={programId}
            blockNum={program.blockNum}
            currentWeek={program.currentWeek}
            currentDay={program.currentDay}
            cycle={program.cycle}
            days={program.days}
            waveExercises={waveExercises}
            getEffectiveMax={getEffectiveMax}
            maxesLoading={maxesLoading}
            maxesError={maxesError}
            onSelectDay={async (i) => { await setCurrentDay(i); setShowSettings(false) }}
            onOpenSettings={() => setShowSettings(true)}
            onWeekChange={handleWeekChange}
            onReload={handleAdvance}
            onAdvanceWeek={handleAdvanceWeek}
            onAdvanceBlock={handleAdvanceBlock}
            onArchiveExercise={archiveExercise}
            onSetDefaultWeight={setDefaultWeight}
          />
        )

      case 'history':
        return <HistoryView programId={programId} sourceTemplateId={program.sourceTemplateId} />

      case 'programs':
        if (showNewBuilder) {
          return (
            <WorkoutBuilder
              onComplete={(id) => { setActiveProgramId(id); setShowNewBuilder(false) }}
              onCancel={() => setShowNewBuilder(false)}
            />
          )
        }
        if (showBrowser) {
          return <ProgramBrowser onBack={() => setShowBrowser(false)} />
        }
        return (
          <ProgramBuilder
            programId={programId}
            onChanged={handleAdvance}
            onBrowseTemplates={() => setShowBrowser(true)}
            onCreateNew={() => setShowNewBuilder(true)}
          />
        )

      case 'goals':
        return <GoalsView programId={programId} />

      default:
        return null
    }
  }

  return (
    <div className="h-screen flex flex-col bg-bg text-text text-[19px] pt-[env(safe-area-inset-top)]">
      <div className="flex-1 overflow-y-auto pb-[calc(64px+env(safe-area-inset-bottom))]">
        <div className="max-w-[500px] mx-auto pb-8">
          {!showSettings && renderContent()}
        </div>
      </div>
      {!showSettings && <BottomNav />}
      <RestTimer durationSeconds={settings.restTimerSeconds} visible={!showSettings && currentView === 'workout' && program.days.length > 0} />
      <AnimatePresence>
        {showSettings && (
          <SettingsPage onClose={() => setShowSettings(false)} programId={programId} onReset={handleReset} />
        )}
      </AnimatePresence>
    </div>
  )
}
