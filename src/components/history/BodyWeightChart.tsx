import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'

interface BodyWeightPoint {
  label: string
  weight: number
  rollingAvg: number
}

interface BodyWeightChartProps {
  data: BodyWeightPoint[]
  unit: string
}

export function BodyWeightChart({ data, unit }: BodyWeightChartProps) {
  // A lone measurement has no line segment. Draw explicit dots so the first
  // weigh-in is visible, and expose values through a tooltip.
  const single = data.length === 1
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data}>
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#8b949e' }} />
        <YAxis domain={['dataMin - 5', 'dataMax + 5']} tick={{ fontSize: 10, fill: '#8b949e' }} />
        <Tooltip
          contentStyle={{ background: '#161b22', border: '1px solid #21262d', borderRadius: 6, fontSize: 11 }}
          labelStyle={{ color: '#8b949e' }}
          formatter={(value: number) => [`${value} ${unit}`, 'Body weight']}
        />
        <Line
          type="monotone"
          dataKey="weight"
          stroke="#f5a623"
          dot={single ? { r: 4, fill: '#f5a623' } : false}
          strokeWidth={2}
        />
        <Line
          type="monotone"
          dataKey="rollingAvg"
          stroke="#636e72"
          dot={single ? { r: 3, fill: '#636e72' } : false}
          strokeWidth={1}
          strokeDasharray="4 4"
        />
      </LineChart>
    </ResponsiveContainer>
  )
}