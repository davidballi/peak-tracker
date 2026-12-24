import type { ComponentPropsWithoutRef } from 'react'

export function ExerciseSelect(props: ComponentPropsWithoutRef<'select'>) {
  // Native WebKit menu buttons can ignore min-height when appearance is auto.
  return (
    <div className="relative mb-3">
      <select {...props} className="appearance-none w-full min-h-[44px] bg-input border border-border-elevated rounded-lg text-bright pl-2 pr-10 text-[17px] disabled:opacity-60" />
      <svg aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  )
}
