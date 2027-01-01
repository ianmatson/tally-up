import type { Component, ComponentPeriod, GoalDetail, GroupDetail } from '$shared/api'
import { addDays, dateMs, daysBetween, msUntil, todayIn } from '$shared/dates'
import { componentShares, type GoalWindow, totalsByComponent } from './progress'

const FLOAT_PRECISION = 1e6
const WHOLE_UNIT_FROM = 10
const DAYS_PER_WEEK = 7

const PERIOD_LABELS: Record<ComponentPeriod, string> = { day: 'today', week: 'this week', month: 'this month' }

const clean = (n: number) => Math.round(n * FLOAT_PRECISION) / FLOAT_PRECISION
const roundUp = (n: number) => (n >= WHOLE_UNIT_FROM ? Math.ceil(n) : Math.ceil(n * 10) / 10)

export function personalTarget(outstanding: number, members: number, fraction = 1) {
  return roundUp(clean(Math.max(0, outstanding) * fraction / members))
}

/** The day, Monday-based week or calendar month containing `today`. */
export function componentPeriodRange(period: ComponentPeriod, today: string): { start: string; days: number } {
  if (period === 'day') return { start: today, days: 1 }
  if (period === 'week') return { start: addDays(today, -((new Date(dateMs(today)).getUTCDay() + 6) % 7)), days: DAYS_PER_WEEK }
  const start = `${today.slice(0, 8)}01`
  const date = new Date(dateMs(start))
  const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString().slice(0, 10)
  return { start, days: daysBetween(start, nextMonth) }
}

export type PersonalGoal = { component: Component; period: string; target: number; logged: number; remaining: number; done: boolean; msLeft: number }

/** 'period' paces each activity over its own day/week/month; 'goal' is an even share of the whole goal. */
export type PersonalScope = 'period' | 'goal'

/** The shared period label when every activity resets on the same schedule, e.g. "this week". */
export function sharedPeriodLabel(components: Component[]): string | null {
  const periods = new Set(components.map((c) => c.period))
  return periods.size === 1 ? PERIOD_LABELS[[...periods][0]] : null
}

/** Every member's logged amount per activity, over the same window `personalGoals` uses for the given scope. */
export function loggedByMember(goal: GoalDetail, today: string, scope: PersonalScope): Map<string, Map<string, number>> {
  const starts = new Map(goal.components.map((c) => [c.id, scope === 'goal' ? goal.startDate : componentPeriodRange(c.period, today).start]))
  const logged = new Map(goal.components.map((c) => [c.id, new Map<string, number>()]))
  for (const { userId, componentId, date, amount } of goal.totals) {
    const start = starts.get(componentId)
    if (!start || date < start || date > today) continue
    const byMember = logged.get(componentId)!
    byMember.set(userId, (byMember.get(userId) ?? 0) + amount)
  }
  for (const byMember of logged.values()) for (const [id, amount] of byMember) byMember.set(id, clean(amount))
  return logged
}

// Reconstruct the opening balance so logs in the current period only advance the bar.
function openingTotals(goal: GoalDetail, start: string) {
  return totalsByComponent(goal.totals.filter(({ date }) => date < start))
}

export function dailyContributionTarget(goal: GoalDetail, today: string, memberCount: number) {
  const before = openingTotals(goal, today)
  const shares = componentShares(goal.components)
  const remaining = goal.components.reduce((sum, c) =>
    sum + shares.get(c.id)! * Math.max(0, 1 - (before.get(c.id) ?? 0) / c.target), 0)
  return remaining / (daysBetween(today, goal.endDate) + 1) / memberCount
}

/** An even share of the whole goal. Unlike the current targets it still reads once the goal has ended. */
export function goalShares(group: GroupDetail, goal: GoalDetail, userId: string, now: Date): PersonalGoal[] {
  const today = todayIn(group.timezone, now)
  if (!group.members.some((m) => m.id === userId) || today < goal.startDate) return []
  const logged = new Map<string, number>()
  for (const day of goal.totals) {
    if (day.userId === userId) logged.set(day.componentId, (logged.get(day.componentId) ?? 0) + day.amount)
  }
  const msLeft = Math.max(0, msUntil(addDays(goal.endDate, 1), group.timezone, now))
  return goal.components.map((component) => {
    const target = personalTarget(component.target, group.members.length)
    const done = clean(logged.get(component.id) ?? 0)
    const remaining = clean(Math.max(0, target - done))
    return { component, period: 'this goal', target, logged: done, remaining, done: remaining === 0, msLeft }
  })
}

/** True when every activity's current period is the whole goal, so the current targets and the goal share are the same thing. */
export function periodsSpanGoal(goal: GoalDetail, today: string): boolean {
  return goal.components.every((c) => {
    const period = componentPeriodRange(c.period, today)
    return period.start <= goal.startDate && addDays(period.start, period.days) > goal.endDate
  })
}

export function personalGoals(group: GroupDetail, goal: GoalDetail, userId: string, now: Date, scope: PersonalScope = 'period'): PersonalGoal[] {
  const today = todayIn(group.timezone, now)
  if (goal.archived || !group.members.some((m) => m.id === userId) || today < goal.startDate || today > goal.endDate) return []
  if (scope === 'goal') return goalShares(group, goal, userId, now)

  const mine = goal.totals.filter((d) => d.userId === userId && d.date <= today)
  const loggedSince = (componentId: string, start: string) =>
    clean(mine.filter((d) => d.componentId === componentId && d.date >= start).reduce((sum, d) => sum + d.amount, 0))

  const balances = new Map<string, Map<string, number>>()
  return goal.components.flatMap((component) => {
    const { start, end, outstanding } = periodWindow(goal, component, today, balances)
    const target = personalTarget(outstanding.amount, group.members.length, outstanding.fraction)
    if (target === 0) return []
    const logged = loggedSince(component.id, start)
    const remaining = clean(Math.max(0, target - logged))
    const msLeft = msUntil(end, group.timezone, now)
    return [{ component, period: PERIOD_LABELS[component.period], target, logged, remaining, done: remaining === 0, msLeft }]
  })
}

/** An activity's current period clipped to the goal, and how much of what was outstanding at its start falls inside it. */
function periodWindow(goal: GoalDetail, component: Component, today: string, balances: Map<string, Map<string, number>>) {
  const { start, end, fraction } = clippedPeriod(goal, component.period, today)
  if (!balances.has(start)) balances.set(start, openingTotals(goal, start))
  const amount = component.target - (balances.get(start)!.get(component.id) ?? 0)
  return { start, end, outstanding: { amount, fraction } }
}

/** One member's target for the period containing `date`, given what the group had logged when it opened. */
export function periodTarget(goal: GoalWindow, component: Pick<Component, 'target' | 'period'>, date: string, members: number, loggedBefore: number) {
  return personalTarget(component.target - clean(loggedBefore), members, clippedPeriod(goal, component.period, date).fraction)
}

function clippedPeriod(goal: GoalWindow, kind: ComponentPeriod, today: string) {
  const period = componentPeriodRange(kind, today)
  const start = period.start < goal.startDate ? goal.startDate : period.start
  const end = [addDays(period.start, period.days), addDays(goal.endDate, 1)].sort()[0]
  return { start, end, fraction: daysBetween(start, end) / (daysBetween(start, goal.endDate) + 1) }
}

export type GroupGoal = PersonalGoal & {
  /** What each member has logged toward the target, by user id. */
  byMember: Map<string, number>
}

/**
 * What the whole group needs for each activity: in its current day, week or month to stay on course ('period'),
 * or across the goal ('goal'). Activities whose target the group has already reached drop out of the period view.
 */
export function groupGoals(group: GroupDetail, goal: GoalDetail, now: Date, scope: PersonalScope = 'period'): GroupGoal[] {
  const today = todayIn(group.timezone, now)
  if (goal.archived || today < goal.startDate || today > goal.endDate) return []
  const logged = loggedByMember(goal, today, scope)
  const balances = new Map<string, Map<string, number>>()
  return goal.components.flatMap((component) => {
    const byMember = logged.get(component.id) ?? new Map<string, number>()
    const total = clean([...byMember.values()].reduce((sum, amount) => sum + amount, 0))
    const window = periodWindow(goal, component, today, balances)
    const target = scope === 'goal' ? component.target : roundUp(clean(Math.max(0, window.outstanding.amount) * window.outstanding.fraction))
    if (target === 0) return []
    const remaining = clean(Math.max(0, target - total))
    const end = scope === 'goal' ? addDays(goal.endDate, 1) : window.end
    const period = scope === 'goal' ? 'this goal' : PERIOD_LABELS[component.period]
    return [{ component, period, target, logged: total, byMember, remaining, done: remaining === 0, msLeft: msUntil(end, group.timezone, now) }]
  })
}
