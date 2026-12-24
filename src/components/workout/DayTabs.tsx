import type { DayWithExercises } from '../../types/program'
import { dayTabLabel } from '../../lib/day-labels'

interface DayTabsProps {
  days: DayWithExercises[]
  currentDay: number
  onSelectDay: (index: number) => void
}

export function DayTabs({ days, currentDay, onSelectDay }: DayTabsProps) {
  return (
    <div className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Workout days">
      {days.map((d, i) => (
        <button
          key={d.id}
          role="tab"
          aria-selected={i === currentDay}
          onClick={() => onSelectDay(i)}
          className={`flex-shrink-0 min-h-[44px] min-w-[44px] px-2.5 py-2.5 border-none rounded-md text-[17px] font-semibold tracking-wide whitespace-nowrap transition-all ${
            i === currentDay
              ? 'bg-border text-accent'
              : 'bg-transparent text-faint hover:text-muted active:text-muted'
          }`}
        >
          {dayTabLabel(d, i)}
        </button>
      ))}
    </div>
  )
}
