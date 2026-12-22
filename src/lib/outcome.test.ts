import { describe, expect, it } from 'vitest'
import type { Component, Entry, GoalDetail, Member } from '$shared/api'
import { goalOutcome } from './outcome'
import { withLogs } from './testing'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 100, weight: 100, period: 'day', relativeTo: null, ratio: null }
const member = (id: string): Member => ({ id, name: id, avatarUrl: null, joinedAt: 0, isAdmin: false })
const entry = (id: string, userId: string, amount: number, date: string): Entry => ({
  id, userId, amounts: [{ componentId: 'p', amount }], date, note: null, occurredAt: 0, createdAt: 0, photoUrl: null, reactions: [], comments: [],
})
const goal = (entries: Entry[], endDate = '2026-12-10'): GoalDetail => withLogs({ id: 'goal', name: 'goal', startDate: '2026-12-01', endDate, archived: false, components: [pushups] }, entries)
const members = ['a', 'b'].map(member)

describe('goalOutcome', () => {
  it('summarizes a finished goal the group completed', () => {
    const outcome = goalOutcome(goal([entry('1', 'a', 30, '2026-12-02'), entry('2', 'b', 70, '2026-12-04')]), members, 'a', 'UTC', new Date('2026-12-20T12:00:00Z'))

    expect(outcome).toMatchObject({ phase: 'finished', fraction: 1, completedOn: '2026-12-04', contributors: 2, elapsed: 1 })
    expect(outcome.you).toEqual({ share: 0.3, rank: 2, of: 2 })
    expect(outcome.trend).toHaveLength(10)
    expect(outcome.trend.at(-1)).toBe(1)
  })

  it('reaches only as far across as an active goal has run', () => {
    const outcome = goalOutcome(goal([entry('1', 'a', 20, '2026-12-02')]), members, 'b', 'UTC', new Date('2026-12-05T12:00:00Z'))

    expect(outcome).toMatchObject({ phase: 'active', fraction: 0.2, completedOn: null, contributors: 1, elapsed: 0.5 })
    expect(outcome.trend).toEqual([0, 0.2, 0.2, 0.2, 0.2])
  })

  it('samples a long goal down to a fixed number of points', () => {
    const outcome = goalOutcome(goal([entry('1', 'a', 20, '2026-12-02')], '2027-03-31'), members, 'a', 'UTC', new Date('2027-04-02T12:00:00Z'))

    expect(outcome.trend).toHaveLength(24)
    expect(outcome.trend[0]).toBe(0)
    expect(outcome.trend.at(-1)).toBe(0.2)
  })

  it('has no place for the viewer before the goal starts', () => {
    expect(goalOutcome(goal([]), members, 'a', 'UTC', new Date('2026-11-20T12:00:00Z'))).toMatchObject({ phase: 'upcoming', trend: [], you: null })
  })
})
