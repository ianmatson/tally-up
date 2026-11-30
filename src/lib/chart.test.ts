import { describe, expect, it } from 'vitest'
import { smoothPath } from './chart'

const controlYs = (d: string) => [...d.matchAll(/C([\d.-]+),([\d.-]+) ([\d.-]+),([\d.-]+)/g)].flatMap((m) => [Number(m[2]), Number(m[4])])

describe('smoothPath', () => {
  it('passes through every point', () => {
    const d = smoothPath([[0, 10], [10, 5], [20, 5], [30, 0]])
    expect(d.startsWith('M0.0,10.0')).toBe(true)
    expect(d).toContain(' 10.0,5.0C')
    expect(d).toContain(' 20.0,5.0C')
    expect(d.endsWith(' 30.0,0.0')).toBe(true)
  })
  it('stays flat on flat stretches and never overshoots a step', () => {
    // A cumulative line that sits still, jumps, then sits still again (y grows downward in SVG).
    const d = smoothPath([[0, 100], [10, 100], [20, 100], [30, 40], [40, 40], [50, 40]])
    for (const y of controlYs(d)) {
      expect(y).toBeGreaterThanOrEqual(40)
      expect(y).toBeLessThanOrEqual(100)
    }
    expect(d).toContain('C3.3,100.0 6.7,100.0 10.0,100.0')
  })
  it('falls back to straight lines for one or two points', () => {
    expect(smoothPath([])).toBe('')
    expect(smoothPath([[0, 0], [5, 5]])).toBe('M0.0,0.0L5.0,5.0')
  })
})
