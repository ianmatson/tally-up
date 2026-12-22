import type { Component, DayTotal, GoalDetail, Member } from '$shared/api'
import { addDays, DAY_MS, dateMs, daysBetween, lastLoggableDate, todayIn, wallClockMs } from '$shared/dates'

const RECENT_DAYS = 7

export type Period = 'all' | 'recent'

export const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'recent', label: `${RECENT_DAYS} days` },
]

export function periodRange(goal: Pick<GoalDetail, 'startDate' | 'endDate'>, today: string, period: Period) {
  const end = lastLoggableDate(goal.endDate, today)
  const recentStart = addDays(end, -(RECENT_DAYS - 1))
  const start = period === 'recent' && recentStart > goal.startDate ? recentStart : goal.startDate
  return { start, end }
}

export function dateRange(start: string, end: string): string[] {
  const days: string[] = []
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day)
  return days
}

export function cumulativeByMember<E extends { userId: string; date: string }>(
  members: Member[],
  entries: E[],
  days: string[],
  valueOf: (entry: E) => number,
): Map<string, number[]> {
  const dayIndex = new Map(days.map((d, i) => [d, i]))
  const daily = new Map(members.map((m) => [m.id, new Array<number>(days.length).fill(0)]))
  const lastDay = days.length - 1
  for (const entry of entries) {
    const row = daily.get(entry.userId)
    if (!row || lastDay < 0) continue
    const i = dayIndex.get(entry.date) ?? (entry.date < days[0] ? 0 : lastDay)
    row[i] += valueOf(entry)
  }
  for (const row of daily.values()) for (let i = 1; i < row.length; i++) row[i] += row[i - 1]
  return daily
}

export function componentShares(components: Pick<Component, 'id' | 'weight'>[]): Map<string, number> {
  const totalWeight = components.reduce((sum, c) => sum + c.weight, 0)
  return new Map(components.map((c) => [c.id, totalWeight > 0 ? c.weight / totalWeight : 0]))
}

export type GoalWindow = Pick<GoalDetail, 'startDate' | 'endDate'>
export const inWindow = (goal: GoalWindow, { date }: { date: string }) => date >= goal.startDate && date <= goal.endDate

/** `contribution` is the share of the whole goal it earned. */
export type Credited = DayTotal & { contribution: number }

export function creditedTotals(goal: Pick<GoalDetail, 'components' | 'totals'>): Credited[] {
  const shares = componentShares(goal.components)
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  return goal.totals.flatMap((total) => {
    const target = targets.get(total.componentId)
    return target === undefined ? [] : [{ ...total, contribution: (total.counted / target) * shares.get(total.componentId)! }]
  })
}

export type ComponentProgress = {
  component: Component
  total: number
  fraction: number
  aheadBy: number
  neededPerDay: number
}

export type GoalProgress = {
  phase: 'upcoming' | 'active' | 'finished'
  today: string
  totalDays: number
  dayNumber: number
  daysLeft: number
  elapsedFraction: number
  overallFraction: number
  daysAhead: number
  complete: boolean
  components: ComponentProgress[]
}

const FLOAT_PRECISION = 1e6

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export function totalsByComponent(days: DayTotal[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const { componentId, amount } of days) totals.set(componentId, (totals.get(componentId) ?? 0) + amount)
  for (const [id, total] of totals) totals.set(id, Math.round(total * FLOAT_PRECISION) / FLOAT_PRECISION)
  return totals
}

export function goalProgress(
  goal: Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'totals'>,
  timeZone: string,
  now = new Date(),
): GoalProgress {
  const today = todayIn(timeZone, now)
  const totalDays = daysBetween(goal.startDate, goal.endDate) + 1
  const phase = today < goal.startDate ? 'upcoming' : today > goal.endDate ? 'finished' : 'active'
  const elapsedFraction = clamp01((wallClockMs(timeZone, now) - dateMs(goal.startDate)) / (totalDays * DAY_MS))
  const dayNumber = Math.min(totalDays, Math.max(0, daysBetween(goal.startDate, today) + 1))
  const daysLeft = phase === 'upcoming' ? totalDays : Math.max(0, daysBetween(today, goal.endDate) + 1)

  const totals = totalsByComponent(goal.totals)
  const shares = componentShares(goal.components)
  let overallFraction = 0
  const components = goal.components.map<ComponentProgress>((component) => {
    const total = totals.get(component.id) ?? 0
    const remaining = Math.max(0, component.target - total)
    overallFraction += clamp01(total / component.target) * shares.get(component.id)!
    return {
      component,
      total,
      fraction: total / component.target,
      aheadBy: total - component.target * elapsedFraction,
      neededPerDay: daysLeft > 0 ? remaining / daysLeft : remaining,
    }
  })

  return {
    phase,
    today,
    totalDays,
    dayNumber,
    daysLeft,
    elapsedFraction,
    overallFraction,
    daysAhead: (overallFraction - elapsedFraction) * totalDays,
    complete: components.length > 0 && components.every((c) => c.total >= c.component.target),
    components,
  }
}

type DailyGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'totals'>

const daysSoFar = (goal: GoalWindow, today: string) => (today < goal.startDate ? [] : dateRange(goal.startDate, lastLoggableDate(goal.endDate, today)))

/** Each component's running total at the end of every day from the start of the goal through today. */
export function dailyComponentTotals(goal: DailyGoal, today: string): Map<string, number[]> {
  const days = daysSoFar(goal, today)
  const dayIndex = new Map(days.map((day, i) => [day, i]))
  const totals = new Map(goal.components.map((c) => [c.id, new Array<number>(days.length).fill(0)]))
  for (const { componentId, date, amount } of goal.totals) {
    const i = dayIndex.get(date)
    const row = totals.get(componentId)
    if (i !== undefined && row) row[i] += amount
  }
  for (const row of totals.values()) for (let i = 1; i < row.length; i++) row[i] += row[i - 1]
  return totals
}

export function dailyGroupProgress(goal: DailyGoal, today: string, totals = dailyComponentTotals(goal, today)): number[] {
  const shares = componentShares(goal.components)
  return daysSoFar(goal, today).map((_, i) => goal.components.reduce((sum, c) => sum + clamp01(totals.get(c.id)![i] / c.target) * shares.get(c.id)!, 0))
}

export type MemberScore = {
  member: Member
  contribution: number
  byComponent: Record<string, { amount: number; contribution: number }>
}

export function memberScores(members: Member[], components: Component[], credited: Pick<Credited, 'userId' | 'componentId' | 'amount' | 'contribution'>[]): MemberScore[] {
  const scores = new Map<string, MemberScore>(
    members.map((member) => [
      member.id,
      { member, contribution: 0, byComponent: Object.fromEntries(components.map((c) => [c.id, { amount: 0, contribution: 0 }])) },
    ]),
  )
  for (const { userId, componentId, amount, contribution } of credited) {
    const score = scores.get(userId)
    const part = score?.byComponent[componentId]
    if (!score || !part) continue
    score.contribution += contribution
    part.amount += amount
    part.contribution += contribution
  }
  return [...scores.values()]
}

export type Ranked<T> = { item: T; rank: number; value: number }

export function rankBy<T extends { member: Member }>(items: T[], value: (item: T) => number): Ranked<T>[] {
  const sorted = [...items].sort((a, b) => value(b) - value(a) || a.member.name.localeCompare(b.member.name))
  const ranked: Ranked<T>[] = []
  sorted.forEach((item, i) => {
    const v = value(item)
    const tied = i > 0 && Math.abs(v - ranked[i - 1].value) < 1e-6
    ranked.push({ item, value: v, rank: tied ? ranked[i - 1].rank : i + 1 })
  })
  return ranked
}
