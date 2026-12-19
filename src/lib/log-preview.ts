import type { Entry, EntryAmount, GoalDetail, GroupDetail } from '$shared/api'
import { lastLoggableDate, todayIn } from '$shared/dates'
import { type PersonalGoal, personalGoals } from './personal-goals'
import { componentShares, creditEntries } from './progress'

const DRAFT_ID = 'draft'

export type ActivityPreview = {
  /** The viewer's target for the activity's current day, week or month. Null when it has none, or the log is for another day. */
  target: number | null
  period: string | null
  before: number
  after: number
  /** How much of the typed amount counts toward the goal. Less than the amount once the group passes the activity's target. */
  counted: number
}

/**
 * What saving a log would change for each activity, worked out by scoring the goal with the log added.
 * Editing replaces the entry being edited, so the preview shows the difference the edit makes.
 */
export function logPreview(group: GroupDetail, goal: GoalDetail, userId: string, now: Date, lines: EntryAmount[], editing: Entry | null): Map<string, ActivityPreview> {
  const today = todayIn(group.timezone, now)
  const date = editing?.date ?? lastLoggableDate(goal.endDate, today)
  const base = editing ? goal.entries.filter((e) => e.id !== editing.id) : goal.entries
  const draft: Entry = {
    id: DRAFT_ID,
    userId,
    amounts: lines,
    date,
    note: null,
    occurredAt: editing?.occurredAt ?? now.getTime(),
    createdAt: editing?.createdAt ?? now.getTime(),
    photoUrl: null,
    reactions: [],
    comments: [],
  }
  const without = { ...goal, entries: base }
  const creditedAfter = creditEntries({ ...goal, entries: [...base, draft] })

  const shares = componentShares(goal.components)
  const targets = new Map<string, PersonalGoal>(date === today ? personalGoals(group, without, userId, now).map((t) => [t.component.id, t]) : [])
  const activities = new Map<string, ActivityPreview>()
  for (const component of goal.components) {
    const amount = lines.find((l) => l.componentId === component.id)?.amount ?? 0
    const credited = creditedAfter.find((e) => e.id === DRAFT_ID && e.componentId === component.id)?.contribution ?? 0
    const share = shares.get(component.id) ?? 0
    const target = targets.get(component.id)
    const logged = target?.logged ?? 0
    activities.set(component.id, {
      target: target?.target ?? null,
      period: target?.period ?? null,
      before: logged,
      after: logged + amount,
      counted: share > 0 ? Math.min(amount, (credited / share) * component.target) : 0,
    })
  }

  return activities
}
