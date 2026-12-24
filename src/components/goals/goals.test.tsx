// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GoalCard } from './GoalCard'
import { GoalEditor } from './GoalEditor'
import { useSettingsStore } from '../../store/settingsStore'
import type { GoalWithProgress } from '../../hooks/useGoals'

let root: Root
let host: HTMLDivElement
let selectImpl: (sql: string, params?: unknown[]) => Promise<unknown[]>

vi.mock('../../lib/db', () => ({
  getDb: async () => ({
    select: (sql: string, params?: unknown[]) => selectImpl(sql, params),
  }),
  withTransaction: async (fn: (db: unknown) => Promise<unknown>) => fn({}),
  withWriteLock: async (fn: () => Promise<unknown>) => fn(),
}))

function goal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return {
    id: 'g',
    exerciseId: 'e',
    exerciseName: 'Bench Press',
    goalType: 'weight',
    targetValue: 225,
    currentValue: 225,
    progress: 100,
    deadline: '2027-06-30',
    achievedAt: '2026-06-01T10:15:00.000Z',
    createdAt: '2026-01-01',
    ...overrides,
  }
}

async function render(element: React.ReactElement) {
  await act(async () => root.render(element))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  selectImpl = async () => []
  useSettingsStore.getState().setRaw({ unit_system: 'lb' })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  useSettingsStore.setState(useSettingsStore.getInitialState())
  vi.unstubAllGlobals()
})

describe('GoalCard achievement dates', () => {
  it('shows the actual achievement date instead of the deadline', async () => {
    await render(createElement(GoalCard, { goal: goal(), onEdit: vi.fn(), onDelete: vi.fn() }))
    const expected = new Date('2026-06-01T10:15:00.000Z').toLocaleDateString()
    expect(host.textContent).toContain('Achieved:')
    expect(host.textContent).toContain(expected)
    expect(host.textContent).not.toContain(new Date('2027-06-30T00:00:00').toLocaleDateString())
  })

  it('shows the deadline only while the goal is unachieved', async () => {
    await render(createElement(GoalCard, {
      goal: goal({ achievedAt: null, currentValue: 100, progress: 44 }),
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    }))
    expect(host.textContent).toContain('Deadline:')
    expect(host.textContent).toContain(new Date('2027-06-30T00:00:00').toLocaleDateString())
    expect(host.textContent).not.toContain('Achieved:')
  })
})

describe('GoalEditor exercise labels and modal behavior', () => {
  it('disambiguates duplicate exercise names by day', async () => {
    selectImpl = async () => [
      { id: 'e1', name: 'Bench Press', day_name: 'Push A', day_index: 0, exercise_index: 0 },
      { id: 'e2', name: 'Bench Press', day_name: 'Pull B', day_index: 1, exercise_index: 0 },
      { id: 'e3', name: 'Squat', day_name: 'Legs', day_index: 2, exercise_index: 0 },
    ]
    await render(createElement(GoalEditor, {
      programId: 'p',
      editingGoal: null,
      onSave: vi.fn(),
      onUpdate: vi.fn(),
      onClose: vi.fn(),
    }))
    const options = [...host.querySelectorAll('option')].map((option) => option.textContent)
    expect(options).toEqual(['Bench Press (Push A)', 'Bench Press (Pull B)', 'Squat'])
  })

  it('exposes modal semantics, scrolls within the safe area, and closes on Escape', async () => {
    const onClose = vi.fn()
    await render(createElement(GoalEditor, {
      programId: 'p',
      editingGoal: null,
      onSave: vi.fn(),
      onUpdate: vi.fn(),
      onClose,
    }))
    const dialog = host.querySelector('[role="dialog"]')!
    const sheet = dialog.firstElementChild!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(sheet.className).toContain('overflow-y-auto')
    expect(sheet.className).toContain('max-h-full')
    expect(sheet.className).toContain('pb-[calc(20px+env(safe-area-inset-bottom))]')

    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('surfaces exercise loading failures and retries', async () => {
    selectImpl = async () => { throw new Error('Database offline') }
    await render(createElement(GoalEditor, {
      programId: 'p',
      editingGoal: null,
      onSave: vi.fn(),
      onUpdate: vi.fn(),
      onClose: vi.fn(),
    }))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Database offline')

    selectImpl = async () => [
      { id: 'e1', name: 'Bench Press', day_name: 'Day', day_index: 0, exercise_index: 0 },
    ]
    const retry = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Retry')!
    await act(async () => retry.click())
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.querySelector('option')?.textContent).toBe('Bench Press')
  })
})
