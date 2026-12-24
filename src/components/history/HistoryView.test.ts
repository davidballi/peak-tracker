import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HistoryView } from './HistoryView'
import { SetLogList } from './SetLogList'
import { movement } from '../../lib/athletic'

function entry(overrides: Partial<Parameters<typeof SetLogList>[0]['entries'][number]> = {}) {
  return {
    id: 'set', setIndex: 0, weight: 185, reps: 5 as number | null, isCompleted: false,
    blockNum: 1, weekIndex: 0, cycle: 0, loggedAt: '2026-12-19',
    ...overrides,
  }
}

describe('history navigation', () => {
  it('renders a weight-only incomplete draft without a dangling times symbol', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      entries: [entry({ reps: null })], onDelete: () => {},
    }))
    expect(html).toContain('185 lb')
    expect(html).toContain('Incomplete')
    expect(html).not.toContain('</span><span class="text-dim">x</span>')
    expect(html).not.toContain('185 lb x')
  })

  it('renders a missing bodyweight reps draft without a dangling per-side suffix', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      mode: movement('step_up'),
      entries: [entry({ weight: 50, reps: null })], onDelete: () => {},
    }))
    expect(html).toContain('BW +50 lb')
    expect(html).toContain('Incomplete')
    expect(html).not.toContain('/side')
    expect(html).not.toContain('</span><span class="text-dim">x</span>')
  })

  it('renders a reps-only draft without inventing a zero weight', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      entries: [entry({ weight: null, reps: 5 })], onDelete: () => {},
    }))
    expect(html).toContain('5')
    expect(html).not.toContain('0 lb')
    expect(html).not.toContain('</span><span class="text-dim">x</span>')
  })

  it('treats a missing added weight as BW for a bodyweight draft', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      mode: movement('dips'),
      entries: [entry({ weight: null, reps: 5 })], onDelete: () => {},
    }))
    expect(html).toContain('>BW</span>')
    expect(html).toContain('>5</span>')
    expect(html).not.toContain('0 lb')
  })

  it('gives the delete icon an accessible name', () => {
    const html = renderToStaticMarkup(createElement(SetLogList, {
      entries: [entry()], onDelete: () => {},
    }))
    expect(html).toContain('aria-label="Delete set 1"')
  })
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
