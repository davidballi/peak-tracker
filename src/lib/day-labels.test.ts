import { describe, expect, it } from 'vitest'
import { dayTabLabel, validateDayLabels } from './day-labels'

describe('dayTabLabel', () => {
  it('uses the editable subtitle as the tab title', () => {
    expect(dayTabLabel({ name: 'Day 1', subtitle: 'Squat Day' })).toBe('Squat Day')
  })

  it('falls back to the day name when a legacy subtitle is empty', () => {
    expect(dayTabLabel({ name: 'Lower Body', subtitle: '   ' })).toBe('Lower Body')
  })

  it('never renders a blank tab for legacy empty rows', () => {
    expect(dayTabLabel({ name: '', subtitle: '' }, 0)).toBe('Day 1')
    expect(dayTabLabel({ name: ' ', subtitle: '' }, 2)).toBe('Day 3')
  })
})

describe('validateDayLabels', () => {
  it('requires both a day name and a tab label', () => {
    expect(validateDayLabels('Day 1', 'Squat Day')).toBeNull()
    expect(validateDayLabels('', 'Squat Day')).toMatch(/day name/i)
    expect(validateDayLabels('Day 1', '   ')).toMatch(/tab label/i)
  })
})