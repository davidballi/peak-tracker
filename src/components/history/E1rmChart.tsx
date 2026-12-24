import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import type { E1rmDataPoint } from '../../hooks/useHistory'
import { useSettingsStore, parseSettings } from '../../store/settingsStore'
import { bwMultiple } from '../../lib/calc'
import { displayWeight, useWeightUnit } from '../../lib/units'

interface E1rmChartProps {
  data: E1rmDataPoint[]
  color?: string
}

export function E1rmChart({ data, color = '#f5a623' }: E1rmChartProps) {
  const unit = useWeightUnit()
  const raw = useSettingsStore((s) => s.raw)
  const bodyWeight = parseSettings(raw).bodyWeight

  function CustomTooltip({ active, payload, label }: {
    active?: boolean
    payload?: { payload: E1rmDataPoint }[]
    label?: string
  }) {
    if (!active || !payload?.length) return null
    const { e1rm } = payload[0].payload
    const bwx = bwMultiple(e1rm, bodyWeight)
    return (
      <div className="bg-card border border-border rounded-md px-3 py-2">
        <div className="text-[11px] text-muted">{label}</div>
        <div className="text-[13px] text-accent font-mono">{displayWeight(e1rm, unit)} {unit}</div>
        {bwx !== null && (
          <div className="text-[11px] text-dim">{bwx.toFixed(1)}x BW</div>
        )}
      </div>
    )
  }

  if (data.length === 0) {
    return (
      <div className="text-center py-6 text-faint text-xs">
        No data yet. Log some sets to see your e1RM trend.
      </div>
    )
  }

  return (
    <div className="mb-4">
      <div className="text-[16px] text-dim font-semibold tracking-wider mb-2">ESTIMATED 1RM TREND ({unit})</div>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={data} margin={{ top: 5, right: 5, bottom: 5, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#21262d" />
          <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#636e72' }} />
          <YAxis tick={{ fontSize: 9, fill: '#636e72' }} domain={['dataMin - 10', 'dataMax + 10']} />
          <Tooltip content={<CustomTooltip />} />
          <Line type="monotone" dataKey={(point: E1rmDataPoint) => displayWeight(point.e1rm, unit)} stroke={color} strokeWidth={2} dot={{ r: 3, fill: color }} name="e1RM" />
          <Line
            type="monotone"
            dataKey={(point: E1rmDataPoint) => point.rollingAvg === undefined ? undefined : displayWeight(point.rollingAvg, unit)}
            stroke="#8b949e"
            strokeWidth={1.5}
            strokeDasharray="6 3"
            dot={false}
            name="180d avg"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
