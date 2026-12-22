import type { Component, DayTotal, GoalTotals, PackedTotals } from '$shared/api'
import { addDays, daysBetween } from '$shared/dates'
import { componentShares, type GoalWindow, inWindow } from './progress'

/** One activity in one log. */
export type LogLine = { id: string; userId: string; componentId: string; date: string; amount: number; occurredAt: number; createdAt: number }
export type CreditedLine<L extends LogLine = LogLine> = L & { counted: number; contribution: number }

/** A member needs this many logs before one of them can be called their best. */
const BEST_FROM = 3
/**
 * Goals with more activities than this mark each member's single biggest log instead of a best per activity,
 * which would otherwise put a mark on most of the feed.
 */
const ACTIVITY_BESTS_UP_TO = 5

const chronologically = (a: LogLine, b: LogLine) =>
  a.date.localeCompare(b.date) || a.occurredAt - b.occurredAt || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Rounds off what adding decimals leaves behind, like 0.30000000000000004. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6

type ScoredGoal = GoalWindow & { components: Pick<Component, 'id' | 'target' | 'weight'>[] }

/** What each log inside the goal counts for, oldest first. An activity stops counting once the group reaches its target. */
export function creditLines<L extends LogLine>(goal: ScoredGoal, lines: L[]): CreditedLine<L>[] {
  const shares = componentShares(goal.components)
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  const loggedSoFar = new Map<string, number>()
  return lines
    .filter((line) => inWindow(goal, line) && targets.has(line.componentId))
    .sort(chronologically)
    .map((line) => {
      const target = targets.get(line.componentId)!
      const before = loggedSoFar.get(line.componentId) ?? 0
      loggedSoFar.set(line.componentId, before + line.amount)
      const counted = Math.max(0, Math.min(line.amount, target - before))
      return { ...line, counted, contribution: (counted / target) * shares.get(line.componentId)! }
    })
}

type Best = { count: number; best: number; entryId: string | null }

/** Tracks the largest value seen for a key. A tie has no single best, so nothing is marked until one log stands alone. */
function note(bests: Map<string, Best>, key: string, value: number, entryId: string) {
  const best = bests.get(key) ?? { count: 0, best: 0, entryId: null }
  best.count++
  if (value > best.best) Object.assign(best, { best: value, entryId })
  else if (value === best.best) best.entryId = null
  bests.set(key, best)
}

const standout = ({ count, entryId }: Best) => (count >= BEST_FROM ? entryId : null)

function markLogs(components: ScoredGoal['components'], credited: CreditedLine[]): GoalTotals['marks'] {
  const earned = new Map<string, { userId: string; contribution: number }>()
  for (const { id, userId, contribution } of credited) {
    earned.set(id, { userId, contribution: (earned.get(id)?.contribution ?? 0) + contribution })
  }
  const largest = [...earned.values()].reduce((max, { contribution }) => Math.max(max, contribution), 0)
  const bests: Record<string, string[]> = {}
  if (components.length > ACTIVITY_BESTS_UP_TO) {
    const byMember = new Map<string, Best>()
    for (const [id, { userId, contribution }] of earned) note(byMember, userId, contribution, id)
    return { largest, bests, biggest: [...byMember.values()].flatMap((best) => standout(best) ?? []) }
  }
  for (const { id: componentId } of components) {
    const byMember = new Map<string, Best>()
    for (const line of credited) if (line.componentId === componentId) note(byMember, line.userId, line.amount, line.id)
    for (const best of byMember.values()) {
      const entryId = standout(best)
      if (entryId) (bests[entryId] ??= []).push(componentId)
    }
  }
  return { largest, bests, biggest: [] }
}

/** Adds up a goal's logs into what every score is worked out from. */
export function totalLogs(goal: ScoredGoal, lines: LogLine[]): GoalTotals {
  const credited = creditLines(goal, lines)
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  const days = new Map<string, DayTotal>()
  const logs = new Map<string, Set<string>>()
  const soFar = new Map<string, number>()
  const reachedOn: GoalTotals['reachedOn'] = {}
  const cutShort: GoalTotals['cutShort'] = {}
  for (const { id, userId, componentId, date, amount, counted } of credited) {
    const key = `${userId}\n${componentId}\n${date}`
    const day = days.get(key) ?? { userId, componentId, date, amount: 0, counted: 0 }
    day.amount += amount
    day.counted += counted
    days.set(key, day)
    logs.set(userId, (logs.get(userId) ?? new Set()).add(id))
    const total = (soFar.get(componentId) ?? 0) + amount
    soFar.set(componentId, total)
    if (total >= targets.get(componentId)!) reachedOn[componentId] ??= date
    if (counted < amount && reachedOn[componentId] === date) (cutShort[id] ??= {})[componentId] = clean(counted)
  }
  return {
    totals: [...days.values()].map((day) => ({ ...day, amount: clean(day.amount), counted: clean(day.counted) })),
    logCounts: Object.fromEntries([...logs].map(([userId, ids]) => [userId, ids.size])),
    reachedOn,
    cutShort,
    marks: markLogs(goal.components, credited),
  }
}

/** Groups totals into one row per member and activity, which is several times smaller to save and send. */
export function packTotals(startDate: string, totals: DayTotal[]): PackedTotals[] {
  const rows = new Map<string, Required<PackedTotals>>()
  for (const { userId, componentId, date, amount, counted } of totals) {
    const key = `${userId}\n${componentId}`
    const row = rows.get(key) ?? { userId, componentId, days: [], amounts: [], counted: [] }
    row.days.push(daysBetween(startDate, date))
    row.amounts.push(amount)
    row.counted.push(counted)
    rows.set(key, row)
  }
  return [...rows.values()].map(({ counted, ...row }) => (counted.every((n, i) => n === row.amounts[i]) ? row : { ...row, counted }))
}

export function unpackTotals(startDate: string, packed: PackedTotals[]): DayTotal[] {
  const dates = new Map<number, string>()
  const dateOf = (day: number) => {
    if (!dates.has(day)) dates.set(day, addDays(startDate, day))
    return dates.get(day)!
  }
  return packed.flatMap(({ userId, componentId, days, amounts, counted = amounts }) =>
    days.map((day, i) => ({ userId, componentId, date: dateOf(day), amount: amounts[i], counted: counted[i] })),
  )
}
