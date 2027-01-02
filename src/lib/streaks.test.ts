import { describe, expect, it } from 'vitest'
import type { Component, ComponentPeriod, Entry, GoalStreak, Member } from '$shared/api'
import { addDays } from '$shared/dates'
import { describeGap, describePosition, editedStreak, evenLine, leaderboardScores, memberStreaks, streakMultiplier } from './streaks'
import { withLogs } from './testing'

const dates = { startDate: '2026-11-02', endDate: '2026-11-29' }
const day = (n: number) => addDays(dates.startDate, n - 1)
const activity = (id: string, name: string, unit: string, target: number, period: ComponentPeriod = 'day', weight = 50): Component => ({ id, name, unit, target, weight, period, relativeTo: null, ratio: null })
// A mile is worth 10 pushups, and 1% of the goal is 20 pushups or 2 miles.
const both = [activity('p', 'Pushups', 'reps', 1000), activity('m', 'Running', 'miles', 100, 'week')]
const member = (joined = '2026-10-01'): Member => ({ id: 'a', name: 'a', avatarUrl: null, joinedAt: Date.parse(`${joined}T12:00Z`), isAdmin: false })

let nextId = 0
const log = (n: number, amount = 20, componentId = 'p', userId = 'a'): Entry => ({
  id: String(nextId++), userId, amounts: [{ componentId, amount }], date: day(n), note: null, occurredAt: nextId, createdAt: nextId, photoUrl: null, reactions: [], comments: [],
})
const logs = (from: number, to: number, amount?: number, componentId?: string) => Array.from({ length: to - from + 1 }, (_, i) => log(from + i, amount, componentId))
const onePercent: GoalStreak = { from: day(1), shares: { [day(1)]: 0.01 } }
const goalWith = (entries: Entry[], streak = onePercent, components = both) => ({ ...withLogs({ ...dates, components }, entries), streak })
const streakOn = (today: number, entries: Entry[], streak = onePercent, components = both, who = member()) =>
  memberStreaks(goalWith(entries, streak, components), [who], day(today), 'UTC').get('a')!

it('pays from 3 days and stops growing at 10', () => {
  expect([0, 2, 3, 5, 7, 10, 40].map(streakMultiplier).map((n) => Number(n.toFixed(4)))).toEqual([1, 1, 1.15, 1.25, 1.35, 1.5, 1.5])
})

describe('memberStreaks', () => {
  it('counts days on the line and pays from the day after', () => {
    const streak = streakOn(4, logs(1, 4))
    expect(streak.days).toBe(4)
    expect([1, 2, 3, 4].map((n) => streak.multiplierOn(day(n)))).toEqual([1, 1, 1, 1.15])
  })

  it('breaks when a day ends behind the line, but not before it is over', () => {
    expect(streakOn(5, logs(1, 4)).days).toBe(4)
    expect(streakOn(6, logs(1, 4)).days).toBe(0)
    expect(streakOn(4, logs(1, 3, 19.9)).days).toBe(0)
    // What it earned before the reset stays.
    expect(streakOn(6, logs(1, 4)).multiplierOn(day(5))).toBeCloseTo(1.2)
  })

  it('takes any mix of activities, whatever their schedule', () => {
    expect(streakOn(4, [log(1), log(2, 2, 'm'), log(3, 10), log(3, 1, 'm')]).days).toBe(3)
  })

  it('lets extra work cover the days after it', () => {
    // A 6 mile run is worth 3 days.
    expect(streakOn(3, [log(1, 6, 'm')]).days).toBe(3)
    expect(streakOn(4, [log(1, 6, 'm')]).days).toBe(3)
    expect(streakOn(5, [log(1, 6, 'm')]).days).toBe(0)
  })

  it('starts once someone catches up', () => {
    expect(streakOn(5, [log(5, 100)]).days).toBe(1)
  })

  it('starts the line of someone who joins partway on that day', () => {
    expect(streakOn(7, logs(5, 7), onePercent, both, member(day(5)))).toMatchObject({ days: 3, position: { ahead: 0 } })
    expect(streakOn(7, logs(5, 7)).days).toBe(0)
  })

  it('counts from the day streaks are turned on, with earlier work still on the line', () => {
    const late = { ...onePercent, from: day(3) }
    expect(streakOn(5, logs(1, 5), late).days).toBe(3)
    expect(streakOn(5, logs(3, 5), late).days).toBe(0)
  })

  it('ignores logs past the group target', () => {
    const small = [activity('p', 'Pushups', 'reps', 60, 'day', 3), activity('m', 'Running', 'miles', 194, 'week', 97)]
    expect(streakOn(3, logs(1, 3), onePercent, small).days).toBe(3)
    expect(streakOn(5, logs(1, 5), onePercent, small).days).toBe(0)
  })

  it('stops where it is once the group finishes the goal', () => {
    const one = [activity('p', 'Pushups', 'reps', 2000, 'day', 100)]
    expect(streakOn(9, [...logs(1, 4), log(5, 3000, 'p', 'b')], onePercent, one)).toMatchObject({ days: 4, position: null })
    expect(streakOn(40, logs(1, 28))).toMatchObject({ days: 28, position: null })
  })

  it('is empty without streaks', () => {
    expect(memberStreaks({ ...goalWith([]), streak: undefined }, [member()], day(2), 'UTC').size).toBe(0)
  })
})

describe('wording', () => {
  it('says how far ahead or behind, without flattering', () => {
    const at = (today: number, amount: number) => describePosition(streakOn(today, [log(1, amount)]).position!)
    expect(at(1, 20)).toBe('On the line')
    expect(at(1, 59)).toBe('1.9 days ahead')
    expect(at(1, 40)).toBe('1 day ahead')
    expect(at(2, 39.9)).toBe('0.1 days behind')
  })

  it('names what would make up a gap, rounded up', () => {
    expect(describeGap(goalWith([]), 0.0074)).toBe('15 reps pushups or 1.5 miles running, or any mix')
    // Only 10 more pushups fit under the target.
    expect(describeGap(goalWith([log(1, 990)]), 0.01)).toBe('2 miles running, or any mix')
  })
})

describe('leaderboardScores', () => {
  it('adds the bonus to points and leaves the contribution alone', () => {
    const goal = goalWith(logs(1, 4))
    const [score] = leaderboardScores(goal, [member()], day(4), 'UTC')
    expect(score.contribution).toBeCloseTo(0.04)
    expect(score.bonus).toBeCloseTo(0.0015)
    expect(score.points).toBeCloseTo(0.0415)
    const plain = leaderboardScores({ ...goal, streak: undefined }, [member()], day(4), 'UTC')[0]
    expect(plain.points).toBe(plain.contribution)
  })
})

describe('editedStreak', () => {
  const before = { ...dates, components: both }

  it('leaves the line alone when only names change', () => {
    expect(editedStreak(onePercent, before, before, day(5))).toEqual(onePercent)
  })

  it('keeps everyone where they stood when an activity is added', () => {
    // The third activity takes half the goal, so every rep is worth half as much.
    const components = [...both.map((c) => ({ ...c, weight: 25 })), activity('s', 'Squats', 'reps', 1000)]
    const edited = editedStreak(onePercent, before, { ...dates, components }, day(5))
    expect(edited.shares).toEqual({ [day(1)]: 0.005, [day(6)]: 0.01 })
    expect(streakOn(5, logs(1, 5), edited, components).days).toBe(5)
    expect(evenLine(edited, [1, 2, 3, 4, 5, 6].map(day)).at(-1)).toBeCloseTo(0.035)
  })

  it('stays an even share when only what activities are worth changes', () => {
    // Running goes from most of the goal to a small part of it.
    const weighted = (pushups: number) => ({ ...dates, components: [{ ...both[0], weight: pushups }, { ...both[1], weight: 100 - pushups }] })
    const edited = editedStreak(onePercent, weighted(20), weighted(80), day(1))
    expect(edited.shares[day(1)]).toBeCloseTo(0.01)
    expect(editedStreak(edited, weighted(80), weighted(20), day(1)).shares[day(1)]).toBeCloseTo(0.01)
  })

  it('spreads the rest over a new length from tomorrow, and back again', () => {
    const longer = { ...before, endDate: addDays(dates.startDate, 55) }
    const edited = editedStreak(onePercent, before, longer, day(5))
    expect(edited.shares).toEqual({ [day(1)]: 0.01, [day(6)]: 0.005 })
    expect(editedStreak(edited, longer, before, day(7)).shares[day(8)]).toBe(0.01)
  })

  it('moves with a goal that has not started', () => {
    const moved = { ...before, startDate: day(3), endDate: addDays(dates.endDate, 2) }
    expect(editedStreak(onePercent, before, moved, '2026-10-20')).toEqual({ from: day(3), shares: { [day(3)]: 0.01 } })
  })
})
