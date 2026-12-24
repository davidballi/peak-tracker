import { create } from 'zustand'
import { convertWeight } from '../lib/calc'

export type UnitSystem = 'lb' | 'kg'
export type Theme = 'dark' | 'oled'
export type TmRule = 'e1rm' | 'fixed' | 'percent'

export type SettingsKey =
  | 'unit_system'
  | 'body_weight'
  | 'theme'
  | 'haptics_enabled'
  | 'auto_advance_week'
  | 'bar_weight'
  | 'available_plates'
  | 'bar_weight_kg'
  | 'available_plates_kg'
  | 'tm_rule_default'
  | 'tm_increment_default'
  | 'tm_percent_default'
  | 'rest_timer_seconds'

export const SETTINGS_DEFAULTS: Record<SettingsKey, string> = {
  unit_system: 'lb',
  body_weight: '',
  theme: 'dark',
  haptics_enabled: 'true',
  auto_advance_week: 'false',
  bar_weight: '45',
  available_plates: '[45,35,25,10,5,2.5]',
  bar_weight_kg: '20',
  available_plates_kg: '[25,20,15,10,5,2.5,1.25]',
  tm_rule_default: 'e1rm',
  tm_increment_default: '5',
  tm_percent_default: '2.5',
  rest_timer_seconds: '90',
}

export interface ParsedSettings {
  unitSystem: UnitSystem
  bodyWeight: number
  theme: Theme
  hapticsEnabled: boolean
  autoAdvanceWeek: boolean
  /** Bar and plates in the active display unit. */
  barWeight: number
  availablePlates: number[]
  barWeightLb: number
  availablePlatesLb: number[]
  barWeightKg: number
  availablePlatesKg: number[]
  tmRuleDefault: TmRule
  tmIncrementDefault: number
  tmPercentDefault: number
  restTimerSeconds: number
}

export function parseProgression(raw: Record<string, string>) {
  function amount(key: 'tm_increment_default' | 'tm_percent_default') {
    const value = Number(raw[key])
    return Number.isFinite(value) && value > 0 ? value : Number(SETTINGS_DEFAULTS[key])
  }
  const rule = raw.tm_rule_default
  const tmRuleDefault: TmRule = rule === 'fixed' || rule === 'percent' ? rule : 'e1rm'
  return {
    tmRuleDefault,
    tmIncrementDefault: amount('tm_increment_default'),
    tmPercentDefault: amount('tm_percent_default'),
  }
}

function positiveNumber(value: string | undefined): number | undefined {
  const parsed = Number(value)
  return value != null && value.trim() !== '' && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function plateList(raw: Record<string, string>, key: SettingsKey): number[] {
  try {
    const parsed = JSON.parse(raw[key] ?? SETTINGS_DEFAULTS[key])
    if (Array.isArray(parsed)) return parsed
  } catch {
    // Fall through to the unit's standard inventory.
  }
  return JSON.parse(SETTINGS_DEFAULTS[key])
}

export function parseSettings(raw: Record<string, string>): ParsedSettings {
  const get = (key: SettingsKey) => raw[key] ?? SETTINGS_DEFAULTS[key]
  const unitSystem = get('unit_system') as UnitSystem

  const explicitLbBar = positiveNumber(raw.bar_weight)
  const barWeightLb = explicitLbBar ?? Number(SETTINGS_DEFAULTS.bar_weight)
  const availablePlatesLb = plateList(raw, 'available_plates')

  // A legacy metric bar was canonicalized into bar_weight; 45 is also the
  // old default, so only a non-default value counts as an explicit lb bar.
  // Round to the same hundredth the UI displays so a 20 kg bar returns to
  // 20 kg instead of 19.999999 kg, while still preserving an explicit lb bar.
  const legacyBar = explicitLbBar !== undefined && Math.abs(explicitLbBar - 45) > 1e-9
    ? Math.round(convertWeight(explicitLbBar, 'lb', 'kg') * 100) / 100
    : undefined
  const barWeightKg = positiveNumber(raw.bar_weight_kg) ?? legacyBar ?? Number(SETTINGS_DEFAULTS.bar_weight_kg)
  const availablePlatesKg = plateList(raw, 'available_plates_kg')

  return {
    unitSystem,
    bodyWeight: parseFloat(get('body_weight')) || 0,
    theme: get('theme') as Theme,
    hapticsEnabled: get('haptics_enabled') === 'true',
    autoAdvanceWeek: get('auto_advance_week') === 'true',
    barWeight: unitSystem === 'kg' ? barWeightKg : barWeightLb,
    availablePlates: unitSystem === 'kg' ? availablePlatesKg : availablePlatesLb,
    barWeightLb,
    availablePlatesLb,
    barWeightKg,
    availablePlatesKg,
    ...parseProgression(raw),
    restTimerSeconds: parseInt(get('rest_timer_seconds'), 10) || 90,
  }
}

interface SettingsState {
  raw: Record<string, string>
  loaded: boolean
  setRaw: (raw: Record<string, string>) => void
  updateSetting: (key: SettingsKey, value: string) => void
  setLoaded: (loaded: boolean) => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  raw: {},
  loaded: false,
  setRaw: (raw) => set({ raw, loaded: true }),
  updateSetting: (key, value) =>
    set((s) => ({ raw: { ...s.raw, [key]: value } })),
  setLoaded: (loaded) => set({ loaded }),
}))
