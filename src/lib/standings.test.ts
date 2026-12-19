import { describe, expect, it } from 'vitest'
import type { Component, Entry } from '$shared/api'
import { chartFocus, gapEquivalents, lastLogDates, rankMovement, rankSeries, ranksOf } from './standings'

describe('ranksOf', () => {
  it('gives equal values the better rank and skips the places they take', () => {
    expect(ranksOf([5, 9, 5, 0])).toEqual([2, 1, 2, 4])
  })
})

describe('rankSeries', () => {
  it('ranks every series at each point in time', () => {
    expect(rankSeries([{ values: [1, 1, 5] }, { values: [0, 3, 4] }])).toEqual([[1, 2, 1], [2, 1, 2]])
  })
})

describe('rankMovement', () => {
  const series = [
    { id: 'a', values: [3, 3, 3] },
    { id: 'b', values: [1, 2, 9] },
    { id: 'c', values: [2, 2, 2] },
  ]

  it('reports places gained and lost over the window', () => {
    expect([...rankMovement(series, 2)]).toEqual([['a', -1], ['b', 2], ['c', -1]])
  })

  it('says nothing before the totals go back that far, or when nobody had logged by then', () => {
    expect(rankMovement(series, 3).size).toBe(0)
    expect(rankMovement([{ id: 'a', values: [0, 4] }, { id: 'b', values: [0, 1] }], 1).size).toBe(0)
  })
})

describe('chartFocus', () => {
  const ranked = ['a', 'b', 'c', 'd', 'e', 'f']

  it('names the leader, the viewer and their neighbors', () => {
    expect(chartFocus(ranked, 'd')).toEqual(['a', 'c', 'd', 'e'])
  })

  it('fills from the top when the viewer leads or is not ranked', () => {
    expect(chartFocus(ranked, 'a')).toEqual(['a', 'b', 'c', 'd'])
    expect(chartFocus(ranked, 'z')).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('gapEquivalents', () => {
  const component = (id: string, target: number): Component => ({ id, name: id, unit: 'reps', target, weight: 50, period: 'day', relativeTo: null, ratio: null })
  const shares = new Map([['p', 0.5], ['m', 0.5]])

  it('turns a gap in goal share into an amount of each activity', () => {
    const gaps = gapEquivalents(0.01, [component('p', 1000), component('m', 50)], shares, new Map())
    expect(gaps.map((g) => [g.component.id, g.amount])).toEqual([['p', 20], ['m', 1]])
  })

  it('leaves out an activity that is too close to its target to hold the amount', () => {
    const gaps = gapEquivalents(0.01, [component('p', 1000), component('m', 50)], shares, new Map([['p', 990]]))
    expect(gaps.map((g) => g.component.id)).toEqual(['m'])
  })
})

describe('lastLogDates', () => {
  const entry = (userId: string, date: string) => ({ userId, date }) as Entry

  it('finds each member\'s latest log inside the goal, up to today', () => {
    const goal = { startDate: '2026-12-01', endDate: '2026-12-31', entries: [entry('a', '2026-12-03'), entry('a', '2026-12-05'), entry('a', '2026-12-09'), entry('b', '2026-11-30')] }
    expect([...lastLogDates(goal, '2026-12-06')]).toEqual([['a', '2026-12-05']])
  })
})
