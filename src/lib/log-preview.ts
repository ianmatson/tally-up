import type { DayTotal, Entry, EntryAmount, GoalDetail, GroupDetail } from '$shared/api'
import { lastLoggableDate, todayIn } from '$shared/dates'
import { type PersonalGoal, personalGoals } from './personal-goals'
import { inWindow } from './progress'

export type ActivityPreview = {
  /** The viewer's target for the activity's current day, week or month. Null when it has none, or the log is for another day. */
  target: number | null
  period: string | null
  before: number
  after: number
  /** How much of the typed amount counts toward the goal. Less than the amount once the group passes the activity's target. */
  counted: number
}

/** The goal's totals as if a log had never been saved. */
function withoutLog(totals: DayTotal[], log: Entry): DayTotal[] {
  const amounts = new Map(log.amounts.map((line) => [line.componentId, line.amount]))
  return totals.map((day) =>
    day.userId === log.userId && day.date === log.date ? { ...day, amount: day.amount - (amounts.get(day.componentId) ?? 0) } : day,
  )
}

/**
 * What saving a log would change for each activity, worked out against the goal's totals.
 * Editing replaces the entry being edited, so the preview shows the difference the edit makes.
 */
export function logPreview(group: GroupDetail, goal: GoalDetail, userId: string, now: Date, lines: EntryAmount[], editing: Entry | null): Map<string, ActivityPreview> {
  const today = todayIn(group.timezone, now)
  const date = editing?.date ?? lastLoggableDate(goal.endDate, today)
  const totals = editing ? withoutLog(goal.totals, editing) : goal.totals

  /** What the group had logged before this log, which decides how much of it still fits under the target. */
  function loggedBefore(componentId: string): number {
    const sum = (days: DayTotal[]) => days.reduce((total, day) => total + day.amount, 0)
    const activity = totals.filter((day) => day.componentId === componentId)
    // A new log comes after everything else that day. An edited one keeps its place.
    const earlierThatDay = editing?.earlier ? (editing.earlier[componentId] ?? 0) : sum(activity.filter((day) => day.date === date))
    return sum(activity.filter((day) => day.date < date)) + earlierThatDay
  }

  const targets = new Map<string, PersonalGoal>(date === today ? personalGoals(group, { ...goal, totals }, userId, now).map((t) => [t.component.id, t]) : [])
  const activities = new Map<string, ActivityPreview>()
  for (const component of goal.components) {
    const amount = lines.find((l) => l.componentId === component.id)?.amount ?? 0
    const target = targets.get(component.id)
    const logged = target?.logged ?? 0
    activities.set(component.id, {
      target: target?.target ?? null,
      period: target?.period ?? null,
      before: logged,
      after: logged + amount,
      counted: inWindow(goal, { date }) ? Math.max(0, Math.min(amount, component.target - loggedBefore(component.id))) : 0,
    })
  }

  return activities
}
