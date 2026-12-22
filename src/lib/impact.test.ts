import { describe, expect, it } from 'vitest'
import type { Component, Entry } from '$shared/api'
import { entryImpact } from './impact'
import { withLogs } from './testing'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 1000, weight: 100, period: 'day', relativeTo: null, ratio: null }
const entry = (id: string, userId: string, amount: number, order: number): Entry => ({
  id, userId, amounts: [{ componentId: 'p', amount }], date: '2026-12-02', note: null, occurredAt: order, createdAt: order, photoUrl: null, reactions: [], comments: [],
})
const goal = { startDate: '2026-12-01', endDate: '2026-12-31', components: [pushups] }

/** What the feed shows for each of these logs once they are all in. */
function impactsOf(entries: Entry[], components = goal.components) {
  const logged = withLogs({ ...goal, components }, entries)
  return { impacts: new Map(entries.map((e) => [e.id, entryImpact(logged, e)!])), largest: logged.marks.largest }
}

describe('entryImpact', () => {
  it('reports what each entry earned, with nothing for logs past the target', () => {
    const { impacts, largest } = impactsOf([entry('1', 'a', 900, 1), entry('2', 'b', 200, 2), entry('3', 'a', 50, 3)])

    expect(impacts.get('1')?.contribution).toBeCloseTo(0.9)
    expect(impacts.get('2')?.contribution).toBeCloseTo(0.1)
    expect(impacts.get('3')?.contribution).toBe(0)
    expect(largest).toBeCloseTo(0.9)
  })

  it('marks a member\'s biggest log once they have logged the activity three times', () => {
    const two = impactsOf([entry('1', 'a', 10, 1), entry('2', 'a', 30, 2)])
    expect(two.impacts.get('2')?.bests).toEqual([])

    const three = impactsOf([entry('1', 'a', 10, 1), entry('2', 'a', 30, 2), entry('3', 'a', 20, 3)])
    expect(three.impacts.get('2')?.bests).toEqual(['p'])
    expect(three.impacts.get('3')?.bests).toEqual([])
  })

  it('marks only each member\'s most valuable log when the goal has many activities', () => {
    const components = Array.from({ length: 6 }, (_, i) => ({ ...pushups, id: i ? `c${i}` : 'p', weight: 1 }))
    const { impacts } = impactsOf([entry('1', 'a', 10, 1), entry('2', 'a', 30, 2), entry('3', 'a', 20, 3)], components)

    expect([...impacts].map(([id, i]) => [id, i.biggest, i.bests.length])).toEqual([['1', false, 0], ['2', true, 0], ['3', false, 0]])
  })

  it('marks nothing while the biggest log is tied', () => {
    const { impacts } = impactsOf([entry('1', 'a', 30, 1), entry('2', 'a', 30, 2), entry('3', 'a', 20, 3)])
    expect([...impacts.values()].flatMap((i) => i.bests)).toEqual([])
  })
})
