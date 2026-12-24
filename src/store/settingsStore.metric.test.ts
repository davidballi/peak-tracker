import { describe, expect, it } from 'vitest'
import { parseSettings, SETTINGS_DEFAULTS } from './settingsStore'

describe('metric plate and bar settings', () => {
  it('defaults metric users to a 20 kg bar and kilogram plates', () => {
    const parsed = parseSettings({ unit_system: 'kg' })
    expect(parsed.barWeight).toBe(20)
    expect(parsed.availablePlates).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
    expect(parsed.barWeightKg).toBe(20)
    expect(parsed.availablePlatesKg).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
  })

  it('keeps pound defaults and custom pound inventory unchanged', () => {
    const parsed = parseSettings({
      unit_system: 'lb',
      bar_weight: '35',
      available_plates: '[45,25,10]',
    })
    expect(parsed.barWeight).toBe(35)
    expect(parsed.availablePlates).toEqual([45, 25, 10])
    expect(parsed.barWeightLb).toBe(35)
    expect(parsed.availablePlatesLb).toEqual([45, 25, 10])
  })

  it('uses an explicitly saved metric bar and inventory without converting them', () => {
    const parsed = parseSettings({
      unit_system: 'kg',
      bar_weight: '45',
      available_plates: '[45,25,10]',
      bar_weight_kg: '20',
      available_plates_kg: '[20,10,5,2.5,1.25]',
    })
    expect(parsed.barWeight).toBe(20)
    expect(parsed.availablePlates).toEqual([20, 10, 5, 2.5, 1.25])
    expect(parsed.barWeightKg).toBe(20)
    expect(parsed.availablePlatesKg).toEqual([20, 10, 5, 2.5, 1.25])
  })

  it('respects an explicit pound bar when no metric bar was saved', () => {
    const parsed = parseSettings({ unit_system: 'kg', bar_weight: '50' })
    expect(parsed.barWeight).toBe(22.68)
    expect(parsed.barWeightKg).toBe(22.68)
  })

  it('does not let a stale default 45 lb value replace the metric default', () => {
    const parsed = parseSettings({ unit_system: 'kg', bar_weight: '45' })
    expect(parsed.barWeight).toBe(20)
  })

  it('recovers an old canonical 20 kg bar as 20 kg rather than 19.999999', () => {
    const parsed = parseSettings({ unit_system: 'kg', bar_weight: String(20 / 0.45359237) })
    expect(parsed.barWeight).toBe(20)
    expect(parsed.barWeightKg).toBe(20)
  })

  it('persists separate unit inventories across switches', () => {
    const raw = {
      unit_system: 'kg',
      bar_weight: '45',
      available_plates: '[45,25,10]',
      bar_weight_kg: '20',
      available_plates_kg: '[25,20,15,10,5,2.5,1.25]',
    }
    expect(parseSettings(raw).availablePlates).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
    const pounds = parseSettings({ ...raw, unit_system: 'lb' })
    expect(pounds.barWeight).toBe(45)
    expect(pounds.availablePlates).toEqual([45, 25, 10])
  })

  it('falls back to the metric default for invalid metric inventory', () => {
    const parsed = parseSettings({ unit_system: 'kg', available_plates_kg: 'bad' })
    expect(parsed.availablePlates).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
  })

  it('declares the new keys in defaults', () => {
    expect(SETTINGS_DEFAULTS.bar_weight_kg).toBe('20')
    expect(JSON.parse(SETTINGS_DEFAULTS.available_plates_kg)).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
  })
})