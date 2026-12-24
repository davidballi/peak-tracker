import { describe, expect, it } from 'vitest'
import { calculatePlates } from './calc'

const KG_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25]

describe('calculatePlates in kilogram denominations', () => {
  it('loads 100 kg on a 20 kg bar as two 20 kg plates per side', () => {
    expect(calculatePlates(100, 20, KG_PLATES, 'kg')).toEqual([20, 20])
  })

  it('loads 22.5 kg on a 20 kg bar as one 1.25 kg plate per side', () => {
    expect(calculatePlates(22.5, 20, KG_PLATES)).toEqual([1.25])
  })

  it('returns no combination rather than an underloaded bar', () => {
    expect(calculatePlates(21, 20, KG_PLATES)).toEqual([])
    expect(calculatePlates(62, 20, [25, 10])).toEqual([])
  })

  it('still backtracks for limited metric inventories', () => {
    expect(calculatePlates(60, 20, [25, 10])).toEqual([10, 10])
    expect(calculatePlates(70, 20, [25, 10])).toEqual([25])
  })
})