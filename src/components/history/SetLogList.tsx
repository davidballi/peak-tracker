import { useState } from 'react'
import { estimatedOneRepMax } from '../../lib/calc'
import { displayWeight, useWeightUnit } from '../../lib/units'
import { runSuffix } from '../../lib/history-stats'
import type { SetLogEntry } from '../../hooks/useHistory'
import type { movement } from '../../lib/athletic'

interface SetLogListProps {
  mode?: ReturnType<typeof movement>
  entries: SetLogEntry[]
  onDelete: (id: string) => void
}

export function SetLogList({ entries, onDelete, mode }: SetLogListProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const unit = useWeightUnit()

  if (entries.length === 0) {
    return (
      <div className="text-center py-4 text-faint text-xs">No logged sets yet.</div>
    )
  }

  // Group by block/week/cycle (a re-run block gets its own group so it
  // doesn't interleave with the original run's sets)
  const groups = new Map<string, { label: string; entries: SetLogEntry[] }>()
  for (const e of entries) {
    const key = `${e.blockNum}_${e.weekIndex}_${e.cycle}`
    const existing = groups.get(key)
    if (existing) {
      existing.entries.push(e)
    } else {
      groups.set(key, {
        label: `Block ${e.blockNum} · Week ${e.weekIndex + 1}${runSuffix(e.cycle)}`,
        entries: [e],
      })
    }
  }

  return (
    <div className="mb-4">
      <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">SET LOG HISTORY</div>
      {Array.from(groups.values()).map((group) => (
        <div key={group.label} className="mb-3">
          <div className="text-[16px] text-muted font-bold mb-1">{group.label}</div>
          <div className="space-y-0.5">
            {group.entries.map((entry) => {
              const load = entry.weight == null ? null : `${displayWeight(entry.weight, unit)} ${unit}`
              const showMax = entry.isCompleted && !mode?.bodyweight && !mode?.repsOnly && (entry.weight ?? 0) > 0 && (entry.reps ?? 0) > 0
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between py-1 px-2 bg-card rounded text-[17px]"
                >
                  <div className="flex flex-1 flex-wrap items-center gap-x-2">
                    <span className="text-faint w-6">S{entry.setIndex + 1}</span>
                    {entry.reps != null && !mode?.repsOnly && (load != null || mode?.bodyweight) && <>
                      <span className="text-accent font-mono">
                        {mode?.bodyweight ? (entry.weight ? `BW +${load}` : 'BW') : load}
                      </span>
                      <span className="text-dim">x</span>
                    </>}
                    {entry.reps != null ? (
                      <span className="text-bright font-mono">
                        {entry.reps}{mode?.eachSide ? '/side' : mode?.repsOnly ? ' reps' : ''}
                      </span>
                    ) : (
                      !mode?.repsOnly && (
                        mode?.bodyweight
                          ? <span className="text-accent font-mono">{entry.weight ? `BW +${load}` : 'BW'}</span>
                          : load != null && <span className="text-accent font-mono">{load}</span>
                      )
                    )}
                    {showMax && <span className="text-faint">= {displayWeight(estimatedOneRepMax(entry.weight ?? 0, entry.reps ?? 0), unit)} {unit} e1RM</span>}
                    {!entry.isCompleted && <span className="text-muted">Incomplete</span>}
                  </div>
                  {confirmId === entry.id ? (
                    <div className="flex gap-1">
                      <button
                        onClick={() => { onDelete(entry.id); setConfirmId(null) }}
                        className="min-h-[44px] min-w-[44px] text-[16px] text-danger bg-transparent border border-danger rounded px-1.5 py-0.5 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        onClick={() => setConfirmId(null)}
                        className="min-h-[44px] min-w-[44px] text-[16px] text-muted bg-transparent border border-border rounded px-1.5 py-0.5 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      aria-label={`Delete set ${entry.setIndex + 1}`}
                      onClick={() => setConfirmId(entry.id)}
                      className="text-faint hover:text-danger active:text-danger bg-transparent border-none cursor-pointer text-[17px] min-w-[44px] min-h-[44px] flex items-center justify-center"
                    >
                      x
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
