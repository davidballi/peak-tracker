import { useState, useEffect } from 'react'
import { getDb } from '../../lib/db'
import { activateProgram, forkTemplate } from '../../lib/seed'
import { flushWorkoutWrites } from '../../hooks/useWorkoutLog'
import { useAppStore } from '../../store/appStore'

interface ProgramBrowserProps {
  onBack: () => void
}

interface TemplateRow {
  id: string
  name: string
  author: string
  description: string
  days_per_week: number
}

interface ProgramRow {
  id: string
  name: string
  created_at: string
  block_num: number
  current_week: number
  is_active: number
}

export function ProgramBrowser({ onBack }: ProgramBrowserProps) {
  const [templates, setTemplates] = useState<TemplateRow[]>([])
  const [programs, setPrograms] = useState<ProgramRow[]>([])
  const [switching, setSwitching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const setActiveProgramId = useAppStore((s) => s.setActiveProgramId)
  const setCurrentView = useAppStore((s) => s.setCurrentView)

  useEffect(() => {
    async function load() {
      const db = await getDb()
      setPrograms(await db.select<ProgramRow[]>(
        `SELECT id, name, created_at, block_num, current_week, is_active FROM programs
         ORDER BY is_active DESC, created_at DESC, rowid DESC`,
      ))
      setTemplates(await db.select<TemplateRow[]>(
        'SELECT id, name, author, description, days_per_week FROM program_templates',
      ))
    }
    void load().catch((cause) => setError(`Could not load programs: ${cause instanceof Error ? cause.message : String(cause)}`))
  }, [])

  async function switchProgram(activate: () => Promise<string>) {
    setSwitching(true)
    setError(null)
    try {
      await flushWorkoutWrites()
      const programId = await activate()
      setActiveProgramId(programId)
      setCurrentView('workout')
    } catch (cause) {
      setError(`Could not switch programs: ${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div className="px-4 py-4">
      <div className="flex items-center gap-3 mb-4">
        <button
          onClick={onBack}
          disabled={switching}
          className="min-h-[44px] text-[17px] text-muted bg-transparent border border-border rounded-md px-2 py-1 cursor-pointer active:text-bright"
        >
          &larr; Back
        </button>
        <div className="text-[17px] font-semibold text-accent">MY PROGRAMS</div>
      </div>
      {error && <div role="alert" className="sticky top-0 p-3 bg-card text-danger text-[16px] mb-3">{error}</div>}
      <div className="space-y-2 mb-5">
        {programs.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-2 p-4 bg-card border border-border-elevated rounded-lg shadow-card">
            <div className="min-w-0 break-words">
              <div className="text-[19px] font-semibold text-bright">{p.name}</div>
              <div className="text-[16px] text-muted">Block {p.block_num} · Week {p.current_week + 1}</div>
              <div className="text-[15px] text-dim">Created {p.created_at}</div>
            </div>
            {p.is_active ? <span className="text-[16px] text-success">Active</span> : (
              <button
                onClick={() => switchProgram(() => activateProgram(p.id))}
                disabled={switching}
                className="min-h-[44px] px-3 text-[17px] bg-accent text-bg border-none rounded-md cursor-pointer active:opacity-80 disabled:opacity-50"
              >
                Resume
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="text-[17px] font-semibold text-accent mb-2">PROGRAM TEMPLATES</div>
      <div className="text-[17px] text-dim mb-3">
        Fork a template to start a new program. Resume previous programs above to access their workouts and history.
      </div>
      <div className="space-y-2">
        {templates.map((t) => (
          <div key={t.id} className="p-4 bg-card border border-border-elevated rounded-lg shadow-card">
            <div className="flex justify-between items-start mb-2">
              <div>
                <div className="text-[19px] font-semibold text-bright">{t.name}</div>
                <div className="text-[16px] text-muted">{t.author} · {t.days_per_week} days/week</div>
              </div>
              <button
                onClick={() => switchProgram(() => forkTemplate(t.id))}
                disabled={switching}
                className="min-h-[44px] text-[17px] bg-success text-white border-none rounded-md px-3 py-1.5 cursor-pointer active:opacity-80 disabled:opacity-50"
              >
                Fork
              </button>
            </div>
            <div className="text-[17px] text-dim leading-relaxed">{t.description}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
