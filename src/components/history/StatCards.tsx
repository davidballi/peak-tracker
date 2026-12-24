import type { LiftStats } from '../../hooks/useHistory'
import { displayWeight, useWeightUnit } from '../../lib/units'

interface StatCardsProps {
  stats: LiftStats
}

export function StatCards({ stats }: StatCardsProps) {
  const unit = useWeightUnit()
  const change = displayWeight(stats.change, unit)
  const cards = [
    { label: 'Est 1RM', value: displayWeight(stats.currentE1rm, unit) },
    { label: 'Best 1RM', value: displayWeight(stats.bestE1rm, unit) },
    {
      label: 'Change',
      value: `${change >= 0 ? '+' : ''}${change}`,
      color: change > 0 ? 'text-success' : change < 0 ? 'text-danger' : 'text-muted',
    },
    { label: 'TM', value: displayWeight(stats.trainingMax, unit) },
  ]

  return (
    <div className="grid grid-cols-2 min-[480px]:grid-cols-4 gap-2 mb-4">
      {cards.map((card) => (
        <div key={card.label} className="bg-card border border-border-elevated rounded-lg shadow-card p-2.5 text-center">
          <div className="text-[9px] text-faint font-semibold tracking-wider mb-1">{card.label}</div>
          <div className={`text-[18px] font-bold font-mono ${card.color ?? 'text-accent'}`}>
            {card.value}
          </div>
          <div className="text-[9px] text-faint">{unit}</div>
        </div>
      ))}
    </div>
  )
}
