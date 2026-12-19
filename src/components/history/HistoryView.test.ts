import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HistoryView } from './HistoryView'

describe('history navigation', () => {
  it('keeps body weight reachable before any main lifts or exercises exist', () => {
    const html = renderToStaticMarkup(createElement(HistoryView, { programId: 'empty-program' }))
    expect(html).toMatch(/<button[^>]*>BW<\/button>/)
  })
})
