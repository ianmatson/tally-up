import { describe, expect, it } from 'vitest'
import type { Entry, GoalDetail, GroupDetail } from '$shared/api'
import { dailyContributionTarget, groupGoals, loggedByMember, personalGoals, sharedPeriodLabel } from './personal-goals'
import { withLogs } from './testing'

const group: GroupDetail = {
  id: 'dg', name: 'Renamed DG', timezone: 'America/Chicago', isAdmin: true,
  inviteCode: null, goals: [], achievementsEnabled: true,
  members: ['a', 'b'].map((id) => ({ id, name: id, avatarUrl: null, joinedAt: 0, isAdmin: false })),
}
const goal: GoalDetail = withLogs({
  id: 'goal', name: 'Challenge', startDate: '2026-11-01', endDate: '2026-11-28', archived: false,
  components: [
    { id: 'p', name: 'Pushups', unit: 'reps', target: 2800, weight: 1, period: 'day', relativeTo: null, ratio: null },
    { id: 's', name: 'Sit-ups', unit: 'reps', target: 2800, weight: 1, period: 'day', relativeTo: null, ratio: null },
    { id: 'm', name: 'Running', unit: 'miles', target: 56, weight: 1, period: 'week', relativeTo: null, ratio: null },
    { id: 'q', name: 'Squats', unit: 'reps', target: 5600, weight: 1, period: 'day', relativeTo: null, ratio: null },
  ],
}, [])
const entry = (componentId: string, amount: number, date: string, userId = 'a'): Entry => ({
  id: `${componentId}-${date}-${userId}`, amounts: [{ componentId, amount }], date, userId,
  note: null, occurredAt: 0, createdAt: 0, photoUrl: null, reactions: [], comments: [],
})
const now = new Date('2026-11-25T18:00:00Z')
const remaining = (entries: Entry[], time = now) => personalGoals(group, withLogs(goal, entries), 'a', time).map((t) => t.remaining)

describe('personal goals', () => {
  it('prorates the last week through Saturday and holds its Monday target', () => {
    expect(remaining([])).toEqual([350, 350, 28, 700])
  })
  it('limits a partial opening week to the days inside the challenge', () => {
    const [run] = personalGoals(group, { ...goal, components: [goal.components[2]] }, 'a', new Date('2026-11-01T18:00Z'))
    expect(run.target).toBe(1)
  })
  it('holds the weighted daily share and activity target through completion', () => {
    const half = entry('p', 1400, '2026-11-24')
    const before = withLogs(goal, [half])
    const after = withLogs(goal, [half, entry('p', 1400, '2026-11-25', 'b')])
    for (const snapshot of [before, after]) {
      expect(dailyContributionTarget(snapshot, '2026-11-25', 2)).toBe(0.875 / 4 / 2)
      expect(personalGoals(group, snapshot, 'a', now)[0].target).toBe(175)
    }
    expect(dailyContributionTarget(after, '2026-11-26', 2)).toBe(0.75 / 3 / 2)
  })
  it('splits the whole goal evenly and counts every personal log since the start', () => {
    const entries = [entry('p', 20, '2026-11-25'), entry('p', 500, '2026-11-02'), entry('p', 1000, '2026-11-25', 'b'), entry('m', 3, '2026-10-31')]
    const whole = personalGoals(group, withLogs(goal, entries), 'a', now, 'goal')
    expect(whole.map((t) => [t.target, t.logged])).toEqual([[1400, 520], [1400, 0], [28, 0], [2800, 0]])
    expect(whole[0].msLeft).toBe(new Date('2026-11-29T06:00:00Z').getTime() - now.getTime())
  })
  it('keeps activities the group finished in the whole-goal view', () => {
    const finished = withLogs(goal, [entry('p', 2800, '2026-11-24', 'b')])
    expect(personalGoals(group, finished, 'a', now, 'goal').map((t) => [t.component.name, t.done])[0]).toEqual(['Pushups', false])
  })
  it('names the shared period only when every activity resets together', () => {
    expect(sharedPeriodLabel(goal.components)).toBeNull()
    expect(sharedPeriodLabel(goal.components.filter((c) => c.period === 'day'))).toBe('today')
  })
  it("matches each member's own logged amounts in both scopes", () => {
    const entries = [entry('p', 20, '2026-11-25'), entry('p', 500, '2026-11-02'), entry('p', 30, '2026-11-25', 'b'), entry('m', 0.1, '2026-11-24', 'b'), entry('m', 0.2, '2026-11-24', 'b')]
    for (const scope of ['period', 'goal'] as const) {
      const logged = loggedByMember(withLogs(goal, entries), '2026-11-25', scope)
      for (const id of ['a', 'b']) {
        for (const t of personalGoals(group, withLogs(goal, entries), id, now, scope)) expect(logged.get(t.component.id)?.get(id) ?? 0).toBe(t.logged)
      }
    }
  })
  it('subtracts only personal logs in the current day or Monday-based week', () => {
    expect(remaining([
      entry('p', 20, '2026-11-25'), entry('p', 500, '2026-11-24'),
      entry('p', 1000, '2026-11-25', 'b'),
      entry('m', 2.25, '2026-11-23'), entry('m', 1, '2026-11-22'),
      entry('q', 120, '2026-11-25'),
    ])).toEqual([268, 350, 25.75, 580])
  })
  it('resets at group midnight and Monday without carrying surplus or debt', () => {
    const entries = [entry('p', 70, '2026-11-22'), entry('m', 10, '2026-11-22')]
    expect(remaining(entries, new Date('2026-11-23T05:59:00Z'))).toEqual([130, 200, 6, 400])
    expect(remaining(entries, new Date('2026-11-23T06:00:00Z'))).toEqual([228, 234, 23, 467])
  })
  it('accounts for other members’ work before the period starts', () => {
    expect(remaining([entry('p', 2700, '2026-11-24', 'b')])).toEqual([13, 350, 28, 700])
  })
  it('keeps the target fixed after both personal and teammate logs', () => {
    const sixMembers = { ...group, members: Array.from({ length: 6 }, (_, i) => ({ ...group.members[0], id: i === 0 ? 'a' : String(i) })) }
    const screenshotGoal = withLogs(
      { ...goal, startDate: '2026-11-25', endDate: '2027-01-02', components: [{ ...goal.components[0], target: 13650 }] },
      [entry('p', 50, '2026-11-25'), entry('p', 70, '2026-11-25', 'b')],
    )
    const [target] = personalGoals(sixMembers, screenshotGoal, 'a', now)
    expect([target.logged, target.target, target.remaining]).toEqual([50, 59, 9])
  })
  it('leaves out activities the group has already finished', () => {
    const names = personalGoals(group, withLogs(goal, [entry('p', 2800, '2026-11-24', 'b')]), 'a', now).map((t) => t.component.name)
    expect(names).toEqual(['Sit-ups', 'Running', 'Squats'])
  })
  it("lists activities in the goal's saved component order", () => {
    const reordered = { ...goal, components: [goal.components[2], goal.components[0], goal.components[3], goal.components[1]] }
    expect(personalGoals(group, reordered, 'a', now).map((t) => t.component.name)).toEqual(['Running', 'Pushups', 'Squats', 'Sit-ups'])
  })
  it('works in every group and hides for nonmembers, archived and inactive goals', () => {
    expect(remaining([])).toEqual(personalGoals({ ...group, achievementsEnabled: false }, goal, 'a', now).map((t) => t.remaining))
    expect(personalGoals(group, goal, 'outsider', now)).toEqual([])
    expect(personalGoals(group, { ...goal, archived: true }, 'a', now)).toEqual([])
    expect(remaining([], new Date('2026-10-31T18:00:00Z'))).toEqual([])
    expect(remaining([], new Date('2026-11-29T18:00:00Z'))).toEqual([])
  })
  it('rounds reps up and avoids floating-point leftovers for completed miles', () => {
    const smallGoal = withLogs(
      { ...goal, components: [{ ...goal.components[0], target: 2801 }, { ...goal.components[2], target: 2 }] },
      Array.from({ length: 10 }, () => entry('m', 0.1, '2026-11-25')),
    )
    expect(personalGoals(group, smallGoal, 'a', now).map((t) => t.remaining)).toEqual([351, 0])
  })
  it('counts monthly goals from the first of the month and scales the target to its length', () => {
    const monthly = withLogs(
      { ...goal, components: goal.components.map((c) => (c.id === 'q' ? { ...c, period: 'month' as const } : c)) },
      [entry('q', 300, '2026-11-02'), entry('q', 50, '2026-11-25'), entry('q', 999, '2026-11-25', 'b')],
    )
    const squats = personalGoals(group, monthly, 'a', now).find((t) => t.component.id === 'q')!
    expect([squats.period, squats.logged, squats.target]).toEqual(['this month', 350, 2800])
  })
  it('is not done when a decimal log stays below the shown target', () => {
    const run = withLogs({ ...goal, components: [{ ...goal.components[2], target: 8.8, period: 'day' as const }] }, [entry('m', 1.04, '2026-11-25')])
    const [miles] = personalGoals(group, run, 'a', now)
    expect([miles.target, miles.remaining, miles.done]).toEqual([1.1, 0.06, false])
  })
  it('counts down to the end of the period or the goal, whichever comes first', () => {
    const left = Object.fromEntries(personalGoals(group, goal, 'a', now).map((t) => [t.component.id, t.msLeft / 3_600_000]))
    expect(left).toEqual({ p: 12, s: 12, m: 3 * 24 + 12, q: 12 })
  })
})

describe('group goals', () => {
  it('asks the group for every member\'s share of the period and splits what is logged by member', () => {
    const entries = [entry('p', 100, '2026-11-25'), entry('p', 250, '2026-11-25', 'b'), entry('p', 900, '2026-11-24', 'b')]
    const [pushups, , running] = groupGoals(group, withLogs(goal, entries), now)

    expect(pushups).toMatchObject({ target: 475, logged: 350, remaining: 125, done: false })
    expect(pushups.byMember).toEqual(new Map([['a', 100], ['b', 250]]))
    expect(running.target).toBe(56)
  })
  it('measures the whole goal against the activity target', () => {
    const [pushups] = groupGoals(group, withLogs(goal, [entry('p', 900, '2026-11-02', 'b'), entry('p', 100, '2026-11-25')]), now, 'goal')

    expect(pushups).toMatchObject({ target: 2800, logged: 1000, remaining: 1800 })
  })
  it('drops activities the group has finished from the period view, and hides outside the goal', () => {
    const done = withLogs(goal, [entry('p', 2800, '2026-11-02')])

    expect(groupGoals(group, done, now).map((g) => g.component.id)).toEqual(['s', 'm', 'q'])
    expect(groupGoals(group, { ...goal, archived: true }, now)).toEqual([])
    expect(groupGoals(group, goal, new Date('2026-12-05T18:00Z'))).toEqual([])
  })
})
