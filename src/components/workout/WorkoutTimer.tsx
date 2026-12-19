import { useEffect, useState } from 'react'

interface Clock { elapsed: number; started: number | null }

function restore(key: string): Clock {
  try {
    const clock = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Number.isFinite(clock?.elapsed) && (clock.started === null || Number.isFinite(clock.started))) return clock
  } catch { /* Storage can be unavailable in a webview. */ }
  return { elapsed: 0, started: null }
}

export function WorkoutTimer({ id }: { id: string }) {
  const key = `forge:timer:${id}`
  const [clock, setClock] = useState(() => restore(key))
  const [now, setNow] = useState(Date.now)
  const running = clock.started !== null
  useEffect(() => {
    if (!running) return
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(tick)
  }, [running])

  const elapsed = (time: number) => clock.elapsed + Math.max(0, time - (clock.started ?? time))
  const seconds = Math.floor(elapsed(now) / 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  function toggle() {
    const time = Date.now()
    const next = { elapsed: elapsed(time), started: running ? null : time }
    setClock(next)
    setNow(time)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep timing in memory. */ }
  }
  return <div className="flex items-center justify-between px-4 text-muted">
    <span>Workout · <span className="font-mono">{pad(Math.floor(seconds / 60))}:{pad(seconds % 60)}</span></span>
    <button onClick={toggle} className="min-h-[44px] px-2 text-accent active:text-bright">
      {running ? 'Pause' : clock.elapsed ? 'Resume' : 'Start timer'}
    </button>
  </div>
}
