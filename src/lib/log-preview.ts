import type { DayTotal, Entry, EntryAmount, GoalDetail, GroupDetail } from '$shared/api'
import { lastLoggableDate, todayIn } from '$shared/dates'
import { type PersonalGoal, personalGoals } from './personal-goals'
import { entryImpact } from './impact'
import { componentShares, type Credited, creditedTotals, inWindow } from './progress'
import { type LinePosition, memberStreaks } from './streaks'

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

export type StreakPreview = {
  /** What logs on this log's day are worth. 1 until a streak pays. */
  multiplier: number
  /** Extra leaderboard points this log earns, as a share of the goal. */
  bonus: number
  /** Where the viewer stands against today's line, without and with this log. Null once the goal is over. */
  position: { before: LinePosition; after: LinePosition } | null
  /** Days in a row on or ahead of the line once this log is saved. */
  days: number
}

/** What a log does for the viewer's streak, and what the streak does for the log. Null in a goal without streaks. */
export function streakPreview(
  group: GroupDetail,
  goal: GoalDetail,
  userId: string,
  now: Date,
  editing: Entry | null,
  activities: Map<string, ActivityPreview>,
): StreakPreview | null {
  const today = todayIn(group.timezone, now)
  const date = editing?.date ?? lastLoggableDate(goal.endDate, today)
  const me = group.members.filter((member) => member.id === userId)
  const shares = componentShares(goal.components)
  const contribution = goal.components.reduce((sum, { id, target }) => sum + ((activities.get(id)?.counted ?? 0) / target) * shares.get(id)!, 0)
  const credited = creditedTotals(goal).filter((day) => day.userId === userId)
  const without = editing ? [...credited, { userId, date, contribution: -(entryImpact(goal, editing)?.contribution ?? 0) }] : credited
  const streakWith = (days: Pick<Credited, 'userId' | 'date' | 'contribution'>[]) => memberStreaks(goal, me, today, group.timezone, days).get(userId)
  const before = streakWith(without)
  const after = streakWith([...without, { userId, date, contribution }])
  if (!before || !after) return null
  const multiplier = before.multiplierOn(date)
  return {
    multiplier,
    bonus: contribution * (multiplier - 1),
    position: before.position && after.position && !goal.archived ? { before: before.position, after: after.position } : null,
    days: after.days,
  }
}
