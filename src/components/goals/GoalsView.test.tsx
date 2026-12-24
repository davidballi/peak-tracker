// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { GoalWithProgress } from '../../hooks/useGoals'
import { GoalsView } from './GoalsView'
import { useSettingsStore } from '../../store/settingsStore'

const achievedGoal: GoalWithProgress = {
  id: 'g',
  exerciseId: 'e',
  exerciseName: 'Bench Press',
  goalType: 'weight',
  targetValue: 225,
  currentValue: 225,
  progress: 100,
  deadline: '2027-06-30',
  achievedAt: '2026-06-01',
  createdAt: '2026-01-01',
}

let root: Root
let host: HTMLDivElement
let state: {
  goals: GoalWithProgress[]
  loading: boolean
  error: string | null
  createGoal: Mock
  updateGoal: Mock
  deleteGoal: Mock
  checkAchievements: Mock
  retry: Mock
  reload: Mock
}

vi.mock('../../hooks/useGoals', () => ({
  useGoals: () => state,
}))

async function render() {
  await act(async () => root.render(createElement(GoalsView, { programId: 'p' })))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  state = {
    goals: [],
    loading: false,
    error: null,
    createGoal: vi.fn(),
    updateGoal: vi.fn(),
    deleteGoal: vi.fn(),
    checkAchievements: vi.fn(async () => []),
    retry: vi.fn(async () => undefined),
    reload: vi.fn(),
  }
  useSettingsStore.getState().setRaw({ unit_system: 'lb' })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  useSettingsStore.setState(useSettingsStore.getInitialState())
  vi.unstubAllGlobals()
})

describe('GoalsView error recovery and feedback', () => {
  it('shows retryable error feedback without treating the goals as empty', async () => {
    state.error = 'Temporary database failure'
    await render()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Temporary database failure')
    expect(host.textContent).not.toContain('No goals yet')

    const retry = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Retry')!
    await act(async () => retry.click())
    expect(state.retry).toHaveBeenCalledTimes(1)
  })

  it('announces newly reconciled achievements from the first set timestamp', async () => {
    state.checkAchievements = vi.fn(async () => [achievedGoal])
    await render()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Goal achieved: Bench Press!')
  })

  it('contains checkFailures without an unhandled rejection', async () => {
    state.checkAchievements = vi.fn(async () => { throw new Error('Busy database') })
    await render()
    expect(state.checkAchievements).toHaveBeenCalled()
  })
})
