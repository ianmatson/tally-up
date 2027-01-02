import { describe, expect, it } from 'vitest'
import type { Component, Entry, GoalDetail, GroupDetail, Member } from '$shared/api'
import { logPreview, streakPreview } from './log-preview'
import { withLogs } from './testing'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 1000, weight: 50, period: 'day', relativeTo: null, ratio: null }
const miles: Component = { id: 'm', name: 'Run', unit: 'miles', target: 100, weight: 50, period: 'day', relativeTo: null, ratio: null }
const member = (id: string): Member => ({ id, name: id, avatarUrl: null, joinedAt: 0, isAdmin: false })
const group = { id: 'g', name: 'g', timezone: 'UTC', isAdmin: false, inviteCode: null, members: ['a', 'b', 'c'].map(member), goals: [] } satisfies GroupDetail
const now = new Date('2026-12-10T12:00:00Z')

let nextId = 0
const entry = (userId: string, componentId: string, amount: number, date = '2026-12-09'): Entry => ({
  id: String(nextId++), userId, amounts: [{ componentId, amount }], date, note: null, occurredAt: nextId, createdAt: nextId, photoUrl: null, reactions: [], comments: [],
})
const goal = (entries: Entry[]): GoalDetail => withLogs({ id: 'goal', name: 'goal', startDate: '2026-12-01', endDate: '2026-12-31', archived: false, components: [pushups, miles] }, entries)

describe('logPreview', () => {
  it('counts only what fits under the group target', () => {
    const preview = logPreview(group, goal([entry('b', 'p', 980)]), 'a', now, [{ componentId: 'p', amount: 50 }], null)

    expect(preview.get('p')?.counted).toBeCloseTo(20)
  })

  it('measures an edit against the goal without the entry being edited', () => {
    const mine = entry('a', 'p', 100, '2026-12-10')
    const preview = logPreview(group, goal([mine, entry('b', 'p', 150)]), 'a', now, [{ componentId: 'p', amount: 200 }], mine)

    expect(preview.get('p')).toMatchObject({ before: 0, after: 200 })
  })

  it('tracks the viewer\'s target for the current period', () => {
    const preview = logPreview(group, goal([entry('a', 'p', 5, '2026-12-10'), entry('b', 'p', 20, '2026-12-10')]), 'a', now, [{ componentId: 'p', amount: 30 }], null)

    expect(preview.get('p')).toMatchObject({ before: 5, after: 35, period: 'today' })
    expect(preview.get('p')?.target).toBeGreaterThan(0)
  })

  it('leaves period targets out when the entry is for another day', () => {
    const old = entry('a', 'p', 10, '2026-12-05')
    const preview = logPreview(group, goal([old]), 'a', now, [{ componentId: 'p', amount: 40 }], old)

    expect(preview.get('p')?.target).toBeNull()
  })
})

describe('streakPreview', () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`
  // The line rises 1% of the goal a day: 20 pushups, 2 miles or any mix.
  const streak = { from: day(1), shares: { [day(1)]: 0.01 } }
  const preview = (entries: Entry[], amount: number, editing: Entry | null = null) => {
    const scored = { ...goal(entries), streak }
    const lines = [{ componentId: 'p', amount }]
    return streakPreview(group, scored, 'a', now, editing, logPreview(group, scored, 'a', now, lines, editing))!
  }
  const steady = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => entry('a', 'p', 20, day(n)))

  it('shows the bonus and what the log does to the streak', () => {
    const short = preview(steady, 10)
    expect(short.multiplier).toBeCloseTo(1.45)
    expect(short.bonus).toBeCloseTo(0.005 * 0.45)
    expect(short.position!.before.days).toBeCloseTo(-1)
    expect(short.position!.after.days).toBeCloseTo(-0.5)
    expect(short.days).toBe(9)
    expect(preview(steady, 30)).toMatchObject({ days: 10 })
    expect(preview(steady, 30).position!.after.days).toBeCloseTo(0.5)
  })

  it('leaves out the log being edited, and pays what its own day was worth', () => {
    const mine = entry('a', 'p', 20, day(10))
    const today = preview([...steady, mine], 10, mine)
    expect(today.position!.before.days).toBeCloseTo(-1)
    expect(today.position!.after.days).toBeCloseTo(-0.5)
    const old = preview(steady, 20, steady[3])
    expect(old.multiplier).toBeCloseTo(1.15)
    expect(old.days).toBe(9)
  })

  it('is nothing in a goal without streaks', () => {
    expect(streakPreview(group, goal(steady), 'a', now, null, new Map())).toBeNull()
  })
})
