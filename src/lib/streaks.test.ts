import { describe, expect, it } from 'vitest'
import type { Component, ComponentPeriod, Entry, GoalStreaks, Member } from '$shared/api'
import { addDays } from '$shared/dates'
import { packTotals } from './goal-totals'
import { extendStreakTargets, leaderboardScores, memberStreaks, streakMultiplier } from './streaks'
import { withLogs } from './testing'

// Monday 2 November to Sunday 29 November.
const dates = { startDate: '2026-11-02', endDate: '2026-11-29' }
const day = (n: number) => addDays(dates.startDate, n - 1)
const activity = (id: string, period: ComponentPeriod, target = 1e6): Component => ({ id, name: id, unit: 'reps', target, weight: 50, period, relativeTo: null, ratio: null })
const member = (id: string, joined = '2026-10-01'): Member => ({ id, name: id, avatarUrl: null, joinedAt: Date.parse(`${joined}T12:00Z`), isAdmin: false })

let nextId = 0
const log = (n: number, componentId = 'd', amount = 10, userId = 'a'): Entry => ({
  id: String(nextId++), userId, amounts: [{ componentId, amount }], date: day(n), note: null, occurredAt: 0, createdAt: 0, photoUrl: null, reactions: [], comments: [],
})
const logs = (from: number, to: number, componentId = 'd', amount = 10) => Array.from({ length: to - from + 1 }, (_, i) => log(from + i, componentId, amount))
const every = (period: ComponentPeriod, target: number, starts: string[]) => ({ [period]: Object.fromEntries(starts.map((start) => [start, target])) })
const daily = every('day', 10, Array.from({ length: 28 }, (_, i) => day(i + 1)))
const weekly = every('week', 30, [day(1), day(8), day(15), day(22)])

function streakOn(today: number, components: Component[], entries: Entry[], streaks: Partial<GoalStreaks>, who = member('a')) {
  const goal = { ...withLogs({ ...dates, components }, entries), streaks: { from: day(1), judgedFrom: {}, targets: {}, ...streaks } }
  return memberStreaks(goal, [who], day(today), 'UTC').get('a')!
}

describe('streakMultiplier', () => {
  it('starts at 3 days and stops growing at 10', () => {
    expect([0, 2, 3, 5, 7, 10, 40].map(streakMultiplier).map((n) => Number(n.toFixed(4)))).toEqual([1, 1, 1.15, 1.25, 1.35, 1.5, 1.5])
  })
})

describe('memberStreaks', () => {
  const d = [activity('d', 'day')]
  const both = [...d, activity('w', 'week')]

  it('counts completed days and pays from the day after', () => {
    const streak = streakOn(4, d, logs(1, 4), { targets: { d: daily } })
    expect(streak.days).toBe(4)
    expect([1, 2, 3, 4].map((n) => streak.multiplierOn(day(n)))).toEqual([1, 1, 1, 1.15])
  })

  it('does not break on a day that is not over, and breaks once it is', () => {
    expect(streakOn(5, d, logs(1, 4), { targets: { d: daily } }).days).toBe(4)
    expect(streakOn(6, d, logs(1, 4), { targets: { d: daily } }).days).toBe(0)
  })

  it('needs every daily activity', () => {
    const two = [...d, activity('e', 'day')]
    expect(streakOn(4, two, [...logs(1, 3), ...logs(1, 3, 'e', 9)], { targets: { d: daily, e: daily } }).days).toBe(0)
  })

  it('grows through an unfinished week, and resets when the week ends short', () => {
    const targets = { d: daily, w: weekly }
    expect(streakOn(7, both, logs(1, 7), { targets }).days).toBe(7)
    const after = streakOn(8, both, logs(1, 8), { targets })
    expect(after.days).toBe(1)
    // What the streak earned before the reset stays.
    expect(after.multiplierOn(day(7))).toBeCloseTo(1.3)
    expect(streakOn(8, both, [...logs(1, 8), log(6, 'w', 30)], { targets }).days).toBe(8)
  })

  it('without daily activities counts days only once the week is met', () => {
    const w = [activity('w', 'week')]
    const targets = { w: weekly }
    expect(streakOn(6, w, [], { targets }).days).toBe(0)
    expect(streakOn(3, w, [log(1, 'w', 15)], { targets }).days).toBe(0)
    const met = [log(1, 'w', 15), log(4, 'w', 15)]
    expect(streakOn(4, w, met, { targets }).days).toBe(4)
    const next = streakOn(10, w, met, { targets })
    expect(next.days).toBe(7)
    expect(next.multiplier).toBeCloseTo(1.35)
    expect(streakOn(15, w, met, { targets }).days).toBe(0)
  })

  it('does not let a monthly goal build a bonus by waiting', () => {
    const streak = streakOn(20, [activity('m', 'month')], [log(20, 'm', 100)], { targets: { m: every('month', 100, ['2026-11-01']) } })
    expect(streak.multiplier).toBe(1)
    expect(streak.days).toBe(20)
  })

  it('ignores an activity after the group finishes it', () => {
    const small = [activity('d', 'day', 30), activity('e', 'day')]
    expect(streakOn(6, small, [...logs(1, 3), ...logs(1, 6, 'e')], { targets: { d: daily, e: daily } }).days).toBe(6)
  })

  it('pauses when the group has finished everything', () => {
    expect(streakOn(9, [activity('d', 'day', 40)], logs(1, 4), { targets: { d: daily } }).days).toBe(4)
  })

  it('does not judge the week someone joins partway through', () => {
    const late = member('a', day(4))
    const targets = { d: daily, w: weekly }
    expect(streakOn(9, both, logs(4, 9), { targets }, late).days).toBe(6)
    expect(streakOn(15, both, logs(4, 15), { targets }, late).days).toBe(1)
  })

  it('starts from zero on the day streaks are turned on', () => {
    const streak = streakOn(7, d, logs(1, 7), { from: day(5), targets: { d: daily } })
    expect(streak.days).toBe(3)
    expect(streak.multiplierOn(day(4))).toBe(1)
  })

  it('does not hold an activity against anyone on the day it is added', () => {
    const two = [...d, activity('e', 'day')]
    const streaks = { judgedFrom: { e: day(5) }, targets: { d: daily, e: every('day', 10, [day(5), day(6)]) } }
    expect(streakOn(6, two, [...logs(1, 6), log(6, 'e')], streaks).days).toBe(6)
    expect(streakOn(7, two, logs(1, 6), streaks).days).toBe(0)
  })
})

describe('leaderboardScores', () => {
  it('adds the bonus to points and leaves the contribution alone', () => {
    const goal = { ...withLogs({ ...dates, components: [activity('d', 'day', 1000)] }, logs(1, 4)), streaks: { from: day(1), judgedFrom: {}, targets: { d: daily } } }
    const [score] = leaderboardScores(goal, [member('a')], day(4), 'UTC')
    expect(score.contribution).toBeCloseTo(0.04)
    expect(score.bonus).toBeCloseTo(0.0015)
    expect(score.points).toBeCloseTo(0.0415)
    const plain = leaderboardScores({ ...goal, streaks: undefined }, [member('a')], day(4), 'UTC')[0]
    expect(plain.points).toBe(plain.contribution)
  })
})

describe('extendStreakTargets', () => {
  const components = [activity('d', 'day', 280), activity('w', 'week', 400)]
  const goal = { ...dates, components }
  const empty: GoalStreaks = { from: day(1), judgedFrom: {}, targets: {} }
  const packed = (entries: Entry[]) => packTotals(dates.startDate, withLogs(goal, entries).totals)

  it('saves the same targets the app shows, once per period', () => {
    const targets = extendStreakTargets(goal, [], empty, 2, day(1), true)!
    expect(targets).toEqual({ d: { day: { [day(1)]: 5 } }, w: { week: { [day(1)]: 50 } } })
    expect(extendStreakTargets(goal, [], { ...empty, targets }, 2, day(1), true)).toBeNull()
  })

  it('lowers an open target and never raises one', () => {
    const targets = extendStreakTargets(goal, [], empty, 2, day(1), true)!
    expect(extendStreakTargets(goal, [], { ...empty, targets }, 1, day(1), true)).toBeNull()
    expect(extendStreakTargets(goal, [], { ...empty, targets }, 4, day(1), true)!.d.day).toEqual({ [day(1)]: 2.5 })
    const next = extendStreakTargets(goal, packed(logs(1, 1)), { ...empty, targets }, 4, day(2), true)!
    expect(next.d.day).toEqual({ [day(1)]: 5, [day(2)]: 2.5 })
  })

  it('fills in days nobody opened the app, and stops at the end of the goal', () => {
    const targets = extendStreakTargets(goal, [], empty, 2, '2027-02-01', true)!
    expect(Object.keys(targets.d.day!)).toHaveLength(28)
    expect(Object.keys(targets.w.week!)).toHaveLength(4)
  })

  it('keeps closed days and drops the open one when an activity changes schedule', () => {
    const before = extendStreakTargets(goal, [], empty, 2, day(3), true)!
    const changed = { ...goal, components: [activity('d', 'week', 280), components[1]] }
    const after = extendStreakTargets(changed, [], { ...empty, judgedFrom: { d: day(3) }, targets: before }, 2, day(3), true)!
    expect(Object.keys(after.d.day!)).toEqual([day(1), day(2)])
    expect(Object.keys(after.d.week!)).toEqual([day(1)])
  })
})
