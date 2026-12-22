import type { Component, Entry, GoalTotals } from '$shared/api'
import { type LogLine, packTotals, totalLogs, unpackTotals } from './goal-totals'
import type { GoalWindow } from './progress'

const linesOf = (entries: Entry[]): LogLine[] =>
  entries.flatMap(({ id, userId, date, occurredAt, createdAt, amounts }) => amounts.map((line) => ({ id, userId, date, occurredAt, createdAt, ...line })))

/** A goal as the app has it once these logs are in, after the trip through the server's saved totals. */
export function withLogs<G extends GoalWindow & { components: Component[] }>(goal: G, entries: Entry[]): G & GoalTotals {
  const { totals, ...rest } = totalLogs(goal, linesOf(entries))
  return { ...goal, ...rest, totals: unpackTotals(goal.startDate, packTotals(goal.startDate, totals)) }
}
