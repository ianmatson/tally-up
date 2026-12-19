import type { Entry, EntryAmount, GoalDetail, GroupDetail } from '$shared/api'
import { lastLoggableDate, todayIn } from '$shared/dates'
import { currentStandings } from './crowns'
import { type PersonalGoal, personalGoals } from './personal-goals'
import { componentShares, creditEntries, memberScores, rankBy } from './progress'

const TIE = 1e-9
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

export type LogPreview = {
  /** Share of the goal the log adds to the viewer's contribution. */
  gain: number
  rank: { before: number; after: number; of: number }
  /** Members the log moves the viewer past, closest first. */
  passed: string[]
  /** Whoever is still ahead afterwards, and by how much of the goal. */
  next: { userId: string; gap: number } | null
  /** Today's top-contributor crown: taken with this log, or already held. */
  crown: 'takes' | 'holds' | null
  activities: Map<string, ActivityPreview>
}

/**
 * What saving a log would change, worked out by scoring the goal with and without it.
 * Editing replaces the entry being edited, so the preview shows the difference the edit makes.
 */
export function logPreview(group: GroupDetail, goal: GoalDetail, userId: string, now: Date, lines: EntryAmount[], editing: Entry | null): LogPreview {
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
  const withDraft = { ...goal, entries: [...base, draft] }
  const creditedAfter = creditEntries(withDraft)
  const before = rankBy(memberScores(group.members, goal.components, creditEntries(without)), (s) => s.contribution)
  const after = rankBy(memberScores(group.members, goal.components, creditedAfter), (s) => s.contribution)
  const scoreOf = (ranked: typeof before, id: string) => ranked.find((r) => r.item.member.id === id)
  const mineBefore = scoreOf(before, userId)
  const mineAfter = scoreOf(after, userId)

  const aheadOf = (ranked: typeof before, mine: number) => ranked.filter((r) => r.item.member.id !== userId && r.value > mine + TIE)
  const stillAhead = aheadOf(after, mineAfter?.value ?? 0)
  const stillAheadIds = new Set(stillAhead.map((r) => r.item.member.id))
  const passed = aheadOf(before, mineBefore?.value ?? 0)
    .filter((r) => !stillAheadIds.has(r.item.member.id))
    .map((r) => r.item.member.id)
    .reverse()
  const closest = stillAhead.at(-1)

  const leadsToday = (g: typeof without) => {
    const [first] = currentStandings(g, today).overall
    return first?.userIds.length === 1 && first.userIds[0] === userId
  }
  const leads = date === today && leadsToday(withDraft)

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

  return {
    gain: (mineAfter?.value ?? 0) - (mineBefore?.value ?? 0),
    rank: { before: mineBefore?.rank ?? group.members.length, after: mineAfter?.rank ?? group.members.length, of: group.members.length },
    passed,
    next: closest ? { userId: closest.item.member.id, gap: closest.value - (mineAfter?.value ?? 0) } : null,
    crown: !leads ? null : leadsToday(without) ? 'holds' : 'takes',
    activities,
  }
}
