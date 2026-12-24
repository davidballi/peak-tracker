interface DayLabelFields {
  name: string
  subtitle: string
}

/**
 * Canonical workout tab label. The editable subtitle is the tab title;
 * fall back to the day name for older data where only a name exists.
 */
export function dayTabLabel(day: DayLabelFields, index?: number): string {
  const subtitle = day.subtitle.trim()
  if (subtitle) return subtitle
  const name = day.name.trim()
  if (name) return name
  return index === undefined ? 'Day' : `Day ${index + 1}`
}

/** Validation for the day editor's two required labels. */
export function validateDayLabels(name: string, subtitle: string): string | null {
  if (!name.trim()) return 'Enter a day name.'
  if (!subtitle.trim()) return 'Enter a tab label.'
  return null
}
