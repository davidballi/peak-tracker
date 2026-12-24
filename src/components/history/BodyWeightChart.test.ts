import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: unknown }) => children,
  LineChart: ({ children }: { children: unknown }) => children,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => 'tooltip',
  Line: (props: { dataKey: string; dot: unknown }) =>
    `line:${props.dataKey}:dot=${props.dot === false ? 'false' : 'true'}`,
}))

import { BodyWeightChart } from './BodyWeightChart'

describe('body weight chart', () => {
  it('renders a visible point and tooltip for a single measurement', () => {
    const html = renderToStaticMarkup(createElement(BodyWeightChart, {
      data: [{ label: '2026-06-01', weight: 200, rollingAvg: 200 }],
      unit: 'lb',
    }))
    expect(html).toContain('line:weight:dot=true')
    expect(html).toContain('line:rollingAvg:dot=true')
    expect(html).toContain('tooltip')
  })

  it('keeps line-only rendering for a multi-point trend', () => {
    const html = renderToStaticMarkup(createElement(BodyWeightChart, {
      data: [
        { label: '2026-06-01', weight: 200, rollingAvg: 200 },
        { label: '2026-06-02', weight: 201, rollingAvg: 200.5 },
      ],
      unit: 'lb',
    }))
    expect(html).toContain('line:weight:dot=false')
  })
})