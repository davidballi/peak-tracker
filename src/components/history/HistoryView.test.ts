import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HistoryView } from './HistoryView'
import { SetLogList } from './SetLogList'
import { movement } from '../../lib/athletic'

describe('history navigation', () => {
  it('distinguishes BW from added load without treating it as a barbell max', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      mode: movement('dips'), onDelete: () => {},
      entries: [0, 25].map((weight, setIndex) => ({
        weight, setIndex, id: String(setIndex), reps: 8, isCompleted: true,
        blockNum: 1, weekIndex: 0, cycle: 0, loggedAt: '2026-12-19',
      })),
    }))
    expect(html).toContain('BW +25 lb')
    expect(html).toContain('>BW<')
    expect(html).not.toContain('e1RM')
  })

  it('keeps body weight reachable before any main lifts or exercises exist', () => {
    const html = renderToStaticMarkup(createElement(HistoryView, { programId: 'empty-program' }))
    expect(html).toMatch(/<button[^>]*>BW<\/button>/)
  })
})
