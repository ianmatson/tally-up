import type { Component, ComponentPeriod, GoalDetail, GroupDetail } from '$shared/api'
import { addDays, dateMs, daysBetween, msUntil, todayIn } from '$shared/dates'
import { entryLines, goalProgress } from './progress'

const FLOAT_PRECISION = 1e6
const WHOLE_UNIT_FROM = 10
const DAYS_PER_WEEK = 7

const PERIOD_LABELS: Record<ComponentPeriod, string> = { day: 'today', week: 'this week', month: 'this month' }

const clean = (n: number) => Math.round(n * FLOAT_PRECISION) / FLOAT_PRECISION
const roundUp = (n: number) => (n >= WHOLE_UNIT_FROM ? Math.ceil(n) : Math.ceil(n * 10) / 10)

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
  for (const line of entryLines(goal.entries)) {
    const start = starts.get(line.componentId)
    if (!start || line.date < start || line.date < goal.startDate || line.date > today) continue
    const byMember = logged.get(line.componentId)!
    byMember.set(line.userId, (byMember.get(line.userId) ?? 0) + line.amount)
  }
  for (const byMember of logged.values()) for (const [id, amount] of byMember) byMember.set(id, clean(amount))
  return logged
}

export function personalGoals(group: GroupDetail, goal: GoalDetail, userId: string, now: Date, scope: PersonalScope = 'period'): PersonalGoal[] {
  const today = todayIn(group.timezone, now)
  if (goal.archived || !group.members.some((m) => m.id === userId) || today < goal.startDate || today > goal.endDate) return []

  const mine = entryLines(goal.entries).filter((e) => e.userId === userId && e.date >= goal.startDate && e.date <= today)
  const loggedSince = (componentId: string, start: string) =>
    clean(mine.filter((e) => e.componentId === componentId && e.date >= start).reduce((sum, e) => sum + e.amount, 0))

  if (scope === 'goal') {
    const msLeft = msUntil(addDays(goal.endDate, 1), group.timezone, now)
    return goal.components.map((component) => {
      const target = roundUp(clean(component.target / group.members.length))
      const logged = loggedSince(component.id, goal.startDate)
      const remaining = clean(Math.max(0, target - logged))
      return { component, period: 'this goal', target, logged, remaining, done: remaining === 0, msLeft }
    })
  }

  return goalProgress(goal, group.timezone, now).components.flatMap(({ component, neededPerDay }) => {
    const { start, days } = componentPeriodRange(component.period, today)
    const target = roundUp(clean((neededPerDay / group.members.length) * days))
    if (target === 0) return []
    const logged = loggedSince(component.id, start)
    const remaining = clean(Math.max(0, target - logged))
    const end = [addDays(start, days), addDays(goal.endDate, 1)].sort()[0]
    const msLeft = msUntil(end, group.timezone, now)
    return [{ component, period: PERIOD_LABELS[component.period], target, logged, remaining, done: remaining === 0, msLeft }]
  })
}
