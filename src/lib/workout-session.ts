import { v4 as uuid } from 'uuid'
import { validateWeight, validateReps } from './calc'

export interface SetLogState {
  id: string
  exerciseId: string
  setIndex: number
  weight: number | null
  reps: number | null
  isCompleted: boolean
}

interface LoadedSession {
  athleticWarmups?: 2 | 3 | null
  id: string
  logs: Record<string, SetLogState>
}

interface SessionSnapshot {
  athleticWarmups?: 2 | 3 | null
  id: string | null
  logs: Record<string, SetLogState>
  loading: boolean
  saving: boolean
  error: string | null
}

// Independent of React lifetime: queued immutable rows never read a later session's refs.
export function createWorkoutSession(
  read: () => Promise<LoadedSession>,
  write: (workoutId: string, row: Readonly<SetLogState>, remove: boolean, loggedAt: number) => Promise<unknown>,
) {
  let state: SessionSnapshot = { id: null, logs: {}, loading: true, saving: false, error: null }
  const listeners = new Set<() => void>()
  const queue: Array<{ workoutId: string; row: Readonly<SetLogState>; remove: boolean; loggedAt: number }> = []
  let running: Promise<void> | null = null
  let generation = 0
  let loadFailed = false
  let disposed = false
  const reads = new Set<Promise<LoadedSession>>()
  const publish = (patch: Partial<SessionSnapshot>) => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  const drain = (): Promise<void> => {
    if (disposed) return Promise.resolve()
    if (running) return running
    if (state.error) return Promise.resolve()
    if (!queue.length) return Promise.resolve()
    publish({ saving: true })
    running = (async () => {
      try {
        while (queue.length && !disposed) {
          const next = queue[0]
          await write(next.workoutId, next.row, next.remove, next.loggedAt)
          queue.shift()
        }
      } catch (error) {
        if (!disposed) publish({ error: error instanceof Error ? error.message : String(error) })
      } finally {
        running = null
        publish({ saving: false })
      }
    })()
    return running
  }
  const flush = async () => {
    await drain()
    if (disposed) throw new Error('Workout session is no longer active')
    if (state.error) throw new Error(state.error)
  }
  const load = async () => {
    if (disposed) return
    const token = ++generation
    publish({ loading: true })
    try {
      await flush()
      if (disposed) return
      const request = read()
      reads.add(request)
      let loaded: LoadedSession
      try {
        loaded = await request
      } finally {
        reads.delete(request)
      }
      if (token !== generation) return
      loadFailed = false
      publish({ ...loaded, loading: false, error: null })
    } catch (error) {
      if (token !== generation) return
      loadFailed = true
      publish({ loading: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
  const update = (row: SetLogState, remove = false) => {
    if (disposed || !state.id || state.loading || loadFailed) return
    const logs = { ...state.logs }
    if (remove) delete logs[`${row.exerciseId}_${row.setIndex}`]
    else logs[`${row.exerciseId}_${row.setIndex}`] = row
    queue.push({ workoutId: state.id, row: Object.freeze({ ...row }), remove, loggedAt: Date.now() })
    publish({ logs })
    void drain()
  }
  const rowFor = (exerciseId: string, setIndex: number): SetLogState => (
    state.logs[`${exerciseId}_${setIndex}`] ?? {
      id: uuid(), exerciseId, setIndex, weight: null, reps: null, isCompleted: false,
    }
  )
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    load,
    flush,
    // Only for deliberate database replacement/reset, never normal navigation.
    dispose: async () => {
      disposed = true
      generation++
      queue.length = 0
      publish({ id: null, logs: {}, loading: true, error: null })
      await Promise.allSettled([...reads, ...(running ? [running] : [])])
    },
    retry: async () => {
      if (disposed) return
      publish({ error: null })
      await flush()
      if (loadFailed || !state.id) await load()
    },
    edit: (exerciseId: string, setIndex: number, field: 'weight' | 'reps', value: string) => {
      const raw = value === '' ? null : Number(value)
      const validated = field === 'weight' ? validateWeight(raw) : validateReps(raw)
      if (validated !== raw) return
      const existing = state.logs[`${exerciseId}_${setIndex}`]
      if ((existing?.[field] ?? null) === validated) return
      const next = { ...rowFor(exerciseId, setIndex), [field]: validated }
      update(next, !next.isCompleted && next.weight === null && next.reps === null)
    },
    toggle: (exerciseId: string, setIndex: number, weight?: number, reps?: number) => {
      const row = rowFor(exerciseId, setIndex)
      update({
        ...row,
        weight: row.weight ?? validateWeight(weight ?? null),
        reps: row.reps ?? validateReps(reps ?? null),
        isCompleted: !row.isCompleted,
      })
    },
    clear: (exerciseId: string, setIndex: number) => {
      const row = state.logs[`${exerciseId}_${setIndex}`]
      if (row) update(row, true)
    },
  }
}
