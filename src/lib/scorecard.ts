import type { Component, ComponentPeriod, GoalDetail } from '$shared/api'
import { addDays, daysBetween, lastLoggableDate } from '$shared/dates'
import { componentShares, dateRange } from './progress'
import { componentPeriodRange, personalTarget } from './personal-goals'

const EPSILON = 1e-9
const PROJECTION_DAYS = 7
/** Lists longer than this are sorted by what needs attention instead of goal order. */
export const PRIORITIZE_FROM = 5

const clean = (n: number) => Math.round(n * 1e6) / 1e6

export type ScoreRow = { component: Component; logged: number; target: number }

/** Weighted completion of a set of targets, each capped at 100% so extra miles never cover missing reps. */
export function score(rows: ScoreRow[]) {
  let weight = 0
  let earned = 0
  for (const { component, logged, target } of rows) {
    if (target <= 0) continue
    weight += component.weight
    earned += component.weight * Math.min(1, logged / target)
  }
  return weight ? earned / weight : 0
}

/** Unfinished first: by what moves the score most, or by how far behind it is when `overall`. */
export function prioritize<T extends ScoreRow>(rows: T[], overall = false) {
  if (rows.length < PRIORITIZE_FROM) return rows
  const gap = ({ logged, target }: T) => (target > 0 ? Math.max(0, 1 - logged / target) : 0)
  const priority = (row: T) => gap(row) * (overall ? 1 : row.component.weight)
  return rows.toSorted((a, b) => priority(b) - priority(a))
}

export type LogCell = {
  component: Component
  /** Logged on this day alone. */
  logged: number
  /** Logged in the activity's day, week or month up to and including this day. */
  soFar: number
  /** What an even pace through that period asks for by the end of this day. */
  due: number
}

export type LogDay = {
  date: string
  /** Activities the group still had work left on. */
  cells: LogCell[]
  fraction: number
  full: boolean
  missed: boolean
  /** Share of the whole-goal target reached by the end of this day. */
  cumulative: number
}

/**
 * One row per day of the goal so far. Each activity is judged on its own schedule: a daily one against the day's
 * target, a weekly or monthly one against an even pace through that week or month, so Monday's long run keeps the
 * rest of the week on pace. Targets are fixed when their period opens, from what the group had left at that point.
 * A null `userId` logs the whole group against its full targets instead of one member against their share.
 */
export function trainingLog(goal: GoalDetail, userId: string | null, memberCount: number, today: string) {
  const members = userId === null ? 1 : memberCount
  const dates = today < goal.startDate ? [] : dateRange(goal.startDate, lastLoggableDate(goal.endDate, today))
  const afterEnd = addDays(goal.endDate, 1)
  const byDate = new Map<string, typeof goal.entries>()
  for (const entry of goal.entries) {
    if (!byDate.has(entry.date)) byDate.set(entry.date, [])
    byDate.get(entry.date)!.push(entry)
  }
  const shares = componentShares(goal.components)
  const whole = new Map(goal.components.map((c) => [c.id, personalTarget(c.target, members)]))
  const group = new Map<string, number>()
  const mine = new Map<string, number>()
  const periods = new Map<string, { start: string; days: number; target: number; logged: number }>()
  const fractions: number[][] = []

  const days = dates.map<LogDay>((date) => {
    const ranges = new Map<ComponentPeriod, { start: string; end: string }>()
    for (const component of goal.components) {
      if (!ranges.has(component.period)) {
        const range = componentPeriodRange(component.period, date)
        const end = addDays(range.start, range.days)
        ranges.set(component.period, { start: range.start < goal.startDate ? goal.startDate : range.start, end: end > afterEnd ? afterEnd : end })
      }
      const { start, end } = ranges.get(component.period)!
      if (periods.get(component.id)?.start !== start) {
        const length = daysBetween(start, end)
        const target = personalTarget(component.target - (group.get(component.id) ?? 0), members, length / daysBetween(start, afterEnd))
        periods.set(component.id, { start, days: length, target, logged: 0 })
      }
    }
    const loggedToday = new Map<string, number>()
    for (const entry of byDate.get(date) ?? []) {
      for (const { componentId, amount } of entry.amounts) {
        const period = periods.get(componentId)
        if (!period) continue
        group.set(componentId, (group.get(componentId) ?? 0) + amount)
        if (userId !== null && entry.userId !== userId) continue
        mine.set(componentId, (mine.get(componentId) ?? 0) + amount)
        loggedToday.set(componentId, (loggedToday.get(componentId) ?? 0) + amount)
        period.logged += amount
      }
    }
    const cells = goal.components.flatMap<LogCell>((component) => {
      const period = periods.get(component.id)!
      if (period.target <= 0) return []
      const due = clean((period.target * (daysBetween(period.start, date) + 1)) / period.days)
      return [{ component, logged: clean(loggedToday.get(component.id) ?? 0), soFar: clean(period.logged), due }]
    })
    const fraction = score(cells.map((cell) => ({ component: cell.component, logged: cell.soFar, target: cell.due })))
    const reached = goal.components.map((c) => (mine.get(c.id) ?? 0) / whole.get(c.id)!)
    fractions.push(reached)
    return {
      date,
      cells,
      fraction,
      full: cells.length > 0 && cells.every((cell) => cell.soFar + EPSILON >= cell.due),
      missed: date < today && cells.length > 0 && fraction === 0,
      cumulative: goal.components.reduce((sum, c, i) => sum + shares.get(c.id)! * Math.min(1, reached[i]), 0),
    }
  })

  // Project each activity on its own recent rate, from days that are over, then weigh them together.
  const finished = days.length - (today <= goal.endDate ? 1 : 0)
  const recent = Math.min(PROJECTION_DAYS, finished)
  const remaining = days.length ? daysBetween(days.at(-1)!.date, goal.endDate) : 0
  const projection = !days.length || (remaining > 0 && !recent) ? null : goal.components.reduce((sum, c, i) => {
    const rate = recent ? (fractions[finished - 1][i] - (fractions[finished - recent - 1]?.[i] ?? 0)) / recent : 0
    return sum + shares.get(c.id)! * Math.min(1, fractions.at(-1)![i] + rate * remaining)
  }, 0)

  let streak = 0
  let best = 0
  for (const day of days) {
    streak = day.full ? streak + 1 : 0
    best = Math.max(best, streak)
  }
  return { days, projection, best, full: days.filter((d) => d.full).length, missed: days.filter((d) => d.missed).length }
}

export type TrainingLog = ReturnType<typeof trainingLog>

export type CalendarPage = { label: string; weeks: (string | null)[][] }

const MAX_WEEKS_ON_ONE_PAGE = 6
const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
const mondayOf = (date: string) => componentPeriodRange('week', date).start

function weeksBetween(first: string, last: string, start: string, end: string) {
  const weeks: (string | null)[][] = []
  for (let monday = mondayOf(first); monday <= last; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => (d < first || d > last || d < start || d > end ? null : d)))
  }
  return weeks
}

/** Monday-first weeks for the goal: one page while it fits in six rows, otherwise a page per calendar month. */
export function calendarPages(startDate: string, endDate: string): CalendarPage[] {
  const all = weeksBetween(startDate, endDate, startDate, endDate)
  if (all.length <= MAX_WEEKS_ON_ONE_PAGE) return [{ label: '', weeks: all }]
  const pages: CalendarPage[] = []
  for (let first = `${startDate.slice(0, 8)}01`; first <= endDate; ) {
    const range = componentPeriodRange('month', first)
    const next = addDays(first, range.days)
    pages.push({ label: monthLabel.format(new Date(`${first}T00:00:00Z`)), weeks: weeksBetween(first, addDays(next, -1), startDate, endDate) })
    first = next
  }
  return pages
}

/** True when the goal is exactly one calendar month, so "month" is the natural word for it. */
export function isCalendarMonth(startDate: string, endDate: string) {
  return startDate.endsWith('-01') && addDays(endDate, 1) === addDays(startDate, componentPeriodRange('month', startDate).days)
}
