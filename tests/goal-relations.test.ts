import { describe, expect, it } from 'vitest'
import { parseGoal } from '../worker/validate'

const goal = (components: object[]) => ({ name: 'Goal', startDate: '2026-12-01', endDate: '2026-12-31', components })
const pushups = { name: 'Pushups', unit: 'reps', target: 3000 }
const running = { name: 'Running', unit: 'miles', target: 60 }
const plank = { name: 'Plank', unit: 'minutes', target: 120 }
const rounded = (weights: number[]) => weights.map((w) => Math.round(w * 10) / 10)

describe('goal relations', () => {
  it('derives weights from what each activity is worth', () => {
    const { components } = parseGoal(
      goal([
        { ...pushups, relativeTo: null, ratio: null },
        { ...running, relativeTo: 0, ratio: 50 },
        { ...plank, relativeTo: 1, ratio: 0.3125 },
      ]),
    )
    expect(rounded(components.map((c) => c.weight))).toEqual([38.1, 38.1, 23.8])
    expect(components.map((c) => [c.relativeTo, c.ratio])).toEqual([[null, null], [0, 50], [1, 0.3125]])
  })

  it('gives a single activity the whole goal and no comparison', () => {
    const { components } = parseGoal(goal([{ ...pushups, relativeTo: 2, ratio: 9 }]))
    expect(components).toMatchObject([{ weight: 100, relativeTo: null, ratio: null }])
  })

  it('turns weights from older clients into comparisons with the first activity', () => {
    const { components } = parseGoal(goal([{ ...pushups, weight: 40 }, { ...running, weight: 35 }, { ...plank, weight: 25 }]))
    expect(rounded(components.map((c) => c.weight))).toEqual([40, 35, 25])
    expect(components[1]).toMatchObject({ relativeTo: 0, ratio: expect.closeTo(43.75, 6) })
  })

  it('rejects comparisons with an activity that is not above', () => {
    const body = goal([{ ...pushups, relativeTo: null, ratio: null }, { ...running, relativeTo: 1, ratio: 2 }])
    expect(() => parseGoal(body)).toThrow('Set what each activity is worth')
  })

  it('rejects a missing worth', () => {
    const body = goal([{ ...pushups, relativeTo: null, ratio: null }, { ...running, relativeTo: 0, ratio: null }])
    expect(() => parseGoal(body)).toThrow('Set what each activity is worth')
  })
})
