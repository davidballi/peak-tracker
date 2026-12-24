/** Round to nearest 5 lb increment */
export function roundToNearest5(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.round(n / 5) * 5
}

/** Epley formula: estimated 1-rep max from weight × reps */
export function estimatedOneRepMax(weight: number, reps: number): number {
  if (!Number.isFinite(weight) || !Number.isFinite(reps)) return 0
  if (weight <= 0 || reps <= 0) return 0
  if (reps === 1) return weight
  return Math.round(weight * (1 + reps / 30))
}

/** Validation constants for weight and rep inputs */
export const MAX_WEIGHT = 2000
export const MAX_REPS = 100

/** Clamp and validate a weight value. Returns null if invalid. */
export function validateWeight(value: number | null): number | null {
  if (value === null) return null
  if (!Number.isFinite(value) || value < 0) return null
  return Math.min(value, MAX_WEIGHT)
}

/** Clamp and validate a reps value. Returns null if invalid. */
export function validateReps(value: number | null): number | null {
  if (value === null) return null
  if (!Number.isFinite(value) || value < 0) return null
  return Math.min(Math.round(value), MAX_REPS)
}

const LB_TO_KG = 0.45359237

export type WeightUnit = 'lb' | 'kg'

/** Convert a weight value between lb and kg. */
export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (!Number.isFinite(value)) return 0
  if (from === to) return value
  return from === 'lb' ? value * LB_TO_KG : value / LB_TO_KG
}

/** Round to the nearest increment (5 for lb, 2.5 for kg). */
export function roundToNearest(value: number, increment: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.round(value / increment) * increment
}

/** Calculate bodyweight multiple. Returns null if either value is invalid. */
export function bwMultiple(e1rm: number, bodyWeight: number): number | null {
  if (!Number.isFinite(e1rm) || !Number.isFinite(bodyWeight)) return null
  if (e1rm <= 0 || bodyWeight <= 0) return null
  return Math.round((e1rm / bodyWeight) * 100) / 100
}

/**
 * Exact load per side. Works in hundredths so kilogram plates such as 1.25
 * remain exact. Pound mode preserves the original heavier-first selection;
 * kilogram mode prefers practical matched pairs over mixed odd plate sets.
 */
export function calculatePlates(
  targetWeight: number,
  barWeight: number,
  availablePlates: number[],
  unit: WeightUnit = 'lb',
): number[] {
  if (!Number.isFinite(targetWeight) || !Number.isFinite(barWeight)) return []
  if (targetWeight <= barWeight || targetWeight > MAX_WEIGHT || barWeight < 0) return []

  const perSide = (targetWeight - barWeight) * 50
  const target = Math.round(perSide)
  if (Math.abs(perSide - target) > 1e-6 || target <= 0) return []

  const plates = [...new Set(availablePlates
    .filter(p => Number.isFinite(p) && p >= 0.01 && p * 100 <= target + 1e-6)
    .map(p => Math.round(p * 100))
    .filter(p => p > 0))]
    .sort((a, b) => b - a)
  const memo = new Map<number, number[] | null>()

  function isBetter(candidate: number[], current: number[]): boolean {
    if (candidate.length !== current.length) return candidate.length < current.length
    const candidateKinds = new Set(candidate).size
    const currentKinds = new Set(current).size
    if (candidateKinds !== currentKinds) return candidateKinds < currentKinds
    for (let i = 0; i < candidate.length; i++) {
      if (candidate[i] !== current[i]) return candidate[i] > current[i]
    }
    return false
  }

  function fill(index: number, remaining: number): number[] | null {
    if (remaining === 0) return []
    if (index === plates.length) return null
    const key = index * (target + 1) + remaining
    const cached = memo.get(key)
    if (cached !== undefined) return cached

    const plate = plates[index]
    const maxCount = Math.floor(remaining / plate)
    if (unit === 'lb') {
      // Legacy pound behavior: first exact solution using heavier plates first.
      for (let count = maxCount; count >= 0; count--) {
        const suffix = fill(index + 1, remaining - count * plate)
        if (suffix) {
          const result = [...Array<number>(count).fill(plate), ...suffix]
          memo.set(key, result)
          return result
        }
      }
      memo.set(key, null)
      return null
    }

    let best: number[] | null = null
    for (let count = maxCount; count >= 0; count--) {
      if (best && count >= best.length) continue
      const suffix = fill(index + 1, remaining - count * plate)
      if (!suffix) continue
      const candidate = [...Array<number>(count).fill(plate), ...suffix]
      if (!best || isBetter(candidate, best)) best = candidate
    }
    memo.set(key, best)
    return best
  }

  const result = fill(0, target)
  return result ? result.map(p => p / 100) : []
}
