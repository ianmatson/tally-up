import { describe, expect, it } from 'vitest'
import type { Component, Entry } from '$shared/api'
import { crownStatus, crownTallies, currentStandings } from './crowns'
import { withLogs } from './testing'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 100, weight: 50, period: 'day', relativeTo: null, ratio: null }
const miles: Component = { id: 'm', name: 'Run', unit: 'miles', target: 10, weight: 50, period: 'day', relativeTo: null, ratio: null }
const goal = (entries: Entry[]) => withLogs({ startDate: '2026-12-01', endDate: '2026-12-31', components: [pushups, miles] }, entries)

let nextId = 0
const entry = (userId: string, componentId: string, amount: number, date: string): Entry => ({
  id: String(nextId++),
  userId,
  amounts: [{ componentId, amount }],
  date,
  note: null,
  occurredAt: 0,
  createdAt: nextId,
  photoUrl: null,
  reactions: [],
  comments: [],
})

const summary = (tallies: ReturnType<typeof crownTallies>) =>
  Object.fromEntries([...tallies].map(([userId, t]) => [userId, { total: t.total, overall: t.overall, ...Object.fromEntries(t.byComponent) }]))

describe('daily crowns', () => {
  it('awards the overall and each activity leader for every finished day and accumulates them', () => {
    const entries = [
      entry('a', 'p', 20, '2026-12-01'),
      entry('b', 'm', 1, '2026-12-01'),
      entry('b', 'p', 5, '2026-12-02'),
      entry('a', 'm', 2, '2026-12-02'),
    ]
    expect(summary(crownTallies(goal(entries), '2026-12-03'))).toEqual({
      a: { total: 4, overall: 2, p: 1, m: 1 },
      b: { total: 2, p: 1, m: 1, overall: 0 },
    })
  })

  it('waits for the day to end and stops at the goal end date', () => {
    const entries = [entry('a', 'p', 20, '2026-12-03'), entry('a', 'p', 1, '2026-12-31')]
    expect(crownTallies(goal(entries), '2026-12-03').size).toBe(0)
    expect(crownTallies(goal(entries), '2027-02-01').get('a')?.total).toBe(4)
  })

  it('awards no crown on a tie or when logs no longer count toward a reached target', () => {
    const entries = [
      entry('a', 'p', 10, '2026-12-01'),
      entry('b', 'p', 6, '2026-12-01'),
      entry('b', 'p', 4, '2026-12-01'),
      entry('a', 'p', 90, '2026-12-02'),
      entry('b', 'p', 50, '2026-12-03'),
    ]
    expect(summary(crownTallies(goal(entries), '2026-12-10'))).toEqual({ a: { total: 2, overall: 1, p: 1 } })
  })

  it("ranks today's places for each category and groups ties", () => {
    const entries = [
      entry('a', 'p', 10, '2026-12-05'),
      entry('b', 'p', 10, '2026-12-05'),
      entry('c', 'p', 4, '2026-12-05'),
      entry('b', 'm', 1, '2026-12-05'),
      entry('a', 'm', 9, '2026-12-04'),
    ]
    const standings = currentStandings(goal(entries), '2026-12-05')
    expect(standings.overall).toEqual([
      { userIds: ['b'], contribution: 0.1 },
      { userIds: ['a'], contribution: 0.05 },
      { userIds: ['c'], contribution: 0.02 },
    ])
    expect(standings.byComponent.get('p')).toEqual([
      { userIds: ['a', 'b'], contribution: 0.05 },
      { userIds: ['c'], contribution: 0.02 },
    ])
    expect(standings.byComponent.get('m')).toEqual([{ userIds: ['b'], contribution: 0.05 }])
  })
})

describe('weekly and monthly crowns', () => {
  // 2026-12-01 is a Tuesday, so the first week runs Dec 1-6 and the next starts Monday Dec 7.
  const weekly: Component = { id: 'w', name: 'Run', unit: 'miles', target: 100, weight: 50, period: 'week', relativeTo: null, ratio: null }
  const weeklyGoal = (entries: Entry[]) => withLogs({ startDate: '2026-12-01', endDate: '2026-12-09', components: [pushups, weekly] }, entries)
  const entries = [
    entry('a', 'w', 5, '2026-12-01'),
    entry('b', 'w', 3, '2026-12-02'),
    entry('b', 'w', 3, '2026-12-03'),
    entry('a', 'w', 4, '2026-12-08'),
  ]
  const weeklyCrowns = (today: string) => Object.fromEntries([...crownTallies(weeklyGoal(entries), today)].map(([id, t]) => [id, t.byComponent.get('w') ?? 0]))

  it("awards an activity's crown to whoever leads its whole week, once the week ends", () => {
    expect(weeklyCrowns('2026-12-06')).toEqual({ a: 0, b: 0 })
    expect(weeklyCrowns('2026-12-07')).toEqual({ a: 0, b: 7 })
  })
  it('awards seven crowns for a partial last week when the goal ends', () => {
    expect(weeklyCrowns('2026-12-09')).toEqual({ a: 0, b: 7 })
    expect(summary(crownTallies(weeklyGoal(entries), '2026-12-10'))).toEqual({
      a: { total: 9, overall: 2, w: 7 },
      b: { total: 9, overall: 2, w: 7 },
    })
  })
  it('keeps the overall crown daily', () => {
    expect(Object.fromEntries([...crownTallies(weeklyGoal(entries), '2026-12-07')].map(([id, t]) => [id, t.overall]))).toEqual({ a: 1, b: 2 })
  })
  it("ranks the current race over the activity's period so far", () => {
    expect(currentStandings(weeklyGoal(entries), '2026-12-03').byComponent.get('w')).toEqual([
      { userIds: ['b'], contribution: 0.03 },
      { userIds: ['a'], contribution: 0.025 },
    ])
    expect(currentStandings(weeklyGoal(entries), '2026-12-08').byComponent.get('w')).toEqual([{ userIds: ['a'], contribution: 0.02 }])
  })
  it('runs monthly crowns by calendar month', () => {
    const monthly = { ...weekly, period: 'month' as const }
    const goal = withLogs({ startDate: '2026-11-20', endDate: '2026-12-31', components: [monthly] }, [entry('a', 'w', 9, '2026-11-25'), entry('b', 'w', 2, '2026-12-01')])
    expect(crownTallies(goal, '2026-11-30').get('a')?.byComponent.get('w')).toBeUndefined()
    expect(crownTallies(goal, '2026-12-01').get('a')?.byComponent.get('w')).toBe(30)
    expect(crownTallies(goal, '2026-12-01').get('b')?.byComponent.get('w')).toBeUndefined()
    expect(crownTallies(goal, '2027-01-01').get('b')?.byComponent.get('w')).toBe(31)
  })
})

describe('crown status', () => {
  const nameOf = (id: string) => (id === 'me' ? 'You' : id[0].toUpperCase() + id.slice(1))
  const status = (places: { userIds: string[]; contribution: number }[]) => crownStatus(places, 'me', nameOf, String)

  it('names the runner-up and the gap when you lead', () => {
    expect(status([{ userIds: ['me'], contribution: 50 }, { userIds: ['blair'], contribution: 20 }])).toBe('You lead Blair by 30')
    expect(status([{ userIds: ['me'], contribution: 50 }, { userIds: ['blair', 'casey'], contribution: 20 }])).toBe('You lead Blair and Casey by 30')
    expect(status([{ userIds: ['me'], contribution: 50 }])).toBe('You lead')
  })
  it('measures your gap to the leader, not to second place', () => {
    const places = [{ userIds: ['blair'], contribution: 50 }, { userIds: ['casey'], contribution: 40 }, { userIds: ['me'], contribution: 5 }]
    expect(status(places)).toBe("Blair leads · you're 45 behind")
    expect(status(places.slice(0, 2))).toBe("Blair leads · you're 50 behind")
  })
  it('shows ties for the lead', () => {
    expect(status([{ userIds: ['me', 'blair'], contribution: 50 }])).toBe('You and Blair tied')
    expect(status([{ userIds: ['blair', 'casey'], contribution: 50 }])).toBe("Blair and Casey tied · you're 50 behind")
  })
  it('has nothing to say before anyone logs', () => {
    expect(status([])).toBeNull()
  })
})
