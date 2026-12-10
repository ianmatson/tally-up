import { describe, expect, it } from 'vitest'
import { formatRatio, ratesFromWeights, relativeRates, sharesFromRates, weightsFromRelations } from '../shared/relative-weights'

describe('relative weights', () => {
  it('follows chains of relations back to the anchor', () => {
    const rates = relativeRates([
      { key: 'pushups', ref: null, ratio: NaN },
      { key: 'run', ref: 'pushups', ratio: 40 },
      { key: 'plank', ref: 'run', ratio: 0.5 },
    ])
    expect(Object.fromEntries(rates)).toEqual({ pushups: 1, run: 40, plank: 20 })
  })

  it('derives shares from rate times target', () => {
    const rates = new Map([['p', 1], ['r', 40]])
    const shares = sharesFromRates([{ key: 'p', target: 3000 }, { key: 'r', target: 50 }], rates)
    expect(shares.get('p')).toBeCloseTo(0.6)
    expect(shares.get('r')).toBeCloseTo(0.4)
  })

  it('leaves activities with a missing or broken link out of the shares', () => {
    const rates = relativeRates([
      { key: 'a', ref: null, ratio: NaN },
      { key: 'b', ref: 'a', ratio: 0 },
      { key: 'c', ref: 'b', ratio: 2 },
      { key: 'd', ref: 'gone', ratio: 2 },
    ])
    expect(rates.get('b')).toBeNaN()
    expect(rates.get('c')).toBeNaN()
    expect(rates.get('d')).toBeNaN()
    const shares = sharesFromRates(['a', 'b', 'c', 'd'].map((key) => ({ key, target: 10 })), rates)
    expect(shares.get('a')).toBe(1)
    expect(shares.get('c')).toBeNaN()
  })

  it('does not loop forever on a cycle', () => {
    const rates = relativeRates([
      { key: 'a', ref: 'b', ratio: 1 },
      { key: 'b', ref: 'a', ratio: 1 },
    ])
    expect(rates.get('a')).toBeNaN()
  })

  it('round-trips stored weights through ratios', () => {
    const components = [{ target: 3000, weight: 40 }, { target: 60, weight: 35 }, { target: 120, weight: 25 }]
    const [anchor, ...rest] = ratesFromWeights(components)
    const rates = relativeRates([
      { key: '0', ref: null, ratio: NaN },
      ...rest.map((rate, i) => ({ key: String(i + 1), ref: '0', ratio: Number(formatRatio(rate / anchor)) })),
    ])
    const shares = sharesFromRates(components.map((c, i) => ({ key: String(i), target: c.target })), rates)
    expect(components.map((_, i) => shares.get(String(i))! * 100)).toEqual([
      expect.closeTo(40, 4),
      expect.closeTo(35, 4),
      expect.closeTo(25, 4),
    ])
  })

  it('formats ratios without float noise', () => {
    expect(formatRatio(0.1 + 0.2)).toBe('0.3')
    expect(formatRatio(43.75)).toBe('43.75')
    expect(formatRatio(NaN)).toBe('')
  })

  it('gives a single component the whole goal', () => {
    expect(weightsFromRelations([{ target: 3000, relativeTo: null, ratio: null }])).toEqual([100])
  })

  it('derives stored weights from relations by index', () => {
    const weights = weightsFromRelations([
      { target: 3000, relativeTo: null, ratio: null },
      { target: 60, relativeTo: 0, ratio: 50 },
      { target: 120, relativeTo: 1, ratio: 0.3125 },
    ])
    expect(weights.map((w) => Math.round(w * 10) / 10)).toEqual([38.1, 38.1, 23.8])
  })
})
