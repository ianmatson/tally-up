import { describe, expect, it } from 'vitest'
import type { Component, Entry, GoalDetail, GroupDetail, Member } from '$shared/api'
import { logPreview } from './log-preview'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 1000, weight: 50, period: 'day', relativeTo: null, ratio: null }
const miles: Component = { id: 'm', name: 'Run', unit: 'miles', target: 100, weight: 50, period: 'day', relativeTo: null, ratio: null }
const member = (id: string): Member => ({ id, name: id, avatarUrl: null, joinedAt: 0, isAdmin: false })
const group = { id: 'g', name: 'g', timezone: 'UTC', isAdmin: false, inviteCode: null, members: ['a', 'b', 'c'].map(member), goals: [] } satisfies GroupDetail
const now = new Date('2026-12-10T12:00:00Z')

let nextId = 0
const entry = (userId: string, componentId: string, amount: number, date = '2026-12-09'): Entry => ({
  id: String(nextId++), userId, amounts: [{ componentId, amount }], date, note: null, occurredAt: nextId, createdAt: nextId, photoUrl: null, reactions: [], comments: [],
})
const goal = (entries: Entry[]): GoalDetail => ({ id: 'goal', name: 'goal', startDate: '2026-12-01', endDate: '2026-12-31', archived: false, components: [pushups, miles], entries })

describe('logPreview', () => {
  it('shows the share gained, the places climbed and who is still ahead', () => {
    const preview = logPreview(group, goal([entry('a', 'p', 100), entry('b', 'p', 150), entry('c', 'p', 300)]), 'a', now, [{ componentId: 'p', amount: 100 }], null)

    expect(preview.gain).toBeCloseTo(0.05)
    expect(preview.rank).toEqual({ before: 3, after: 2, of: 3 })
    expect(preview.passed).toEqual(['b'])
    expect(preview.next?.userId).toBe('c')
    expect(preview.next?.gap).toBeCloseTo(0.05)
  })

  it('counts only what fits under the group target', () => {
    const preview = logPreview(group, goal([entry('b', 'p', 980)]), 'a', now, [{ componentId: 'p', amount: 50 }], null)

    expect(preview.activities.get('p')?.counted).toBeCloseTo(20)
    expect(preview.gain).toBeCloseTo(0.01)
  })

  it('measures an edit against the goal without the entry being edited', () => {
    const mine = entry('a', 'p', 100, '2026-12-10')
    const preview = logPreview(group, goal([mine, entry('b', 'p', 150)]), 'a', now, [{ componentId: 'p', amount: 200 }], mine)

    expect(preview.gain).toBeCloseTo(0.1)
    expect(preview.rank).toEqual({ before: 2, after: 1, of: 3 })
    expect(preview.activities.get('p')).toMatchObject({ before: 0, after: 200 })
  })

  it('tracks the viewer\'s target for the current period and today\'s crown', () => {
    const preview = logPreview(group, goal([entry('a', 'p', 5, '2026-12-10'), entry('b', 'p', 20, '2026-12-10')]), 'a', now, [{ componentId: 'p', amount: 30 }], null)

    expect(preview.activities.get('p')).toMatchObject({ before: 5, after: 35, period: 'today' })
    expect(preview.activities.get('p')?.target).toBeGreaterThan(0)
    expect(preview.crown).toBe('takes')
  })

  it('leaves period targets out when the entry is for another day', () => {
    const old = entry('a', 'p', 10, '2026-12-05')
    const preview = logPreview(group, goal([old]), 'a', now, [{ componentId: 'p', amount: 40 }], old)

    expect(preview.activities.get('p')?.target).toBeNull()
    expect(preview.crown).toBeNull()
  })
})
