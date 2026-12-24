import { useSettingsStore } from '../store/settingsStore'
import { convertWeight, type WeightUnit } from './calc'

export function useWeightUnit(): WeightUnit {
  return useSettingsStore(state => state.raw.unit_system === 'kg' ? 'kg' : 'lb')
}

export function displayWeight(lb: number, unit: WeightUnit): number {
  return Math.round(convertWeight(lb, 'lb', unit) * 100) / 100
}

export function storedWeight(input: number, unit: WeightUnit): number {
  return convertWeight(input, unit, 'lb')
}
