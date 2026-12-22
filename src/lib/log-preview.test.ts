import { describe, expect, it } from 'vitest'
import type { Component, Entry, GoalDetail, GroupDetail, Member } from '$shared/api'
import { logPreview } from './log-preview'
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
