import type { Component, GoalDetail } from '$shared/api'
import { lastLoggableDate } from '$shared/dates'

const TIE = 1e-9
/** Rank changes are measured against the standings this many days ago. */
export const MOVEMENT_DAYS = 7

/** Competition ranks, highest value first. Equal values share the better rank. */
export function ranksOf(values: number[]): number[] {
  return values.map((value) => 1 + values.filter((other) => other > value + TIE).length)
}

/** Each series' rank at every point in time, from running totals. */
export function rankSeries(series: { values: number[] }[]): number[][] {
  const length = series[0]?.values.length ?? 0
  const ranks = series.map(() => new Array<number>(length))
  for (let i = 0; i < length; i++) {
    ranksOf(series.map((s) => s.values[i])).forEach((rank, s) => (ranks[s][i] = rank))
  }
  return ranks
}

/**
 * Places gained (positive) or lost (negative) over the last `days` days of the running totals.
 * Empty until the totals go back that far and someone had logged by then, because a move from a blank board says nothing.
 */
export function rankMovement(series: { id: string; values: number[] }[], days = MOVEMENT_DAYS): Map<string, number> {
  const last = (series[0]?.values.length ?? 0) - 1
  const then = last - days
  if (then < 0 || !series.some((s) => s.values[then] > TIE)) return new Map()
  const before = ranksOf(series.map((s) => s.values[then]))
  const after = ranksOf(series.map((s) => s.values[last]))
  return new Map(series.map((s, i) => [s.id, before[i] - after[i]]))
}

/**
 * The lines worth naming on a crowded chart: the leader, the viewer and whoever is directly above and below them.
 * `ranked` is ordered best first. Falls back to the top of the board when the viewer is not on it.
 */
export function chartFocus(ranked: string[], userId: string, size = 4): string[] {
  const mine = ranked.indexOf(userId)
  const picks = mine < 0 ? [] : [ranked[0], ranked[mine - 1], userId, ranked[mine + 1]]
  const focus = [...new Set([...picks, ...ranked].filter((id) => id !== undefined))]
  return focus.slice(0, size)
}

export type GapEquivalent = { component: Component; amount: number }

/**
 * What a gap in goal share costs in each activity, e.g. "24 reps of Pushups". Activities the group cannot fit that much
 * more into are left out, because logs past a target do not count.
 */
export function gapEquivalents(gap: number, components: Component[], shares: Map<string, number>, totals: Map<string, number>): GapEquivalent[] {
  return components.flatMap((component) => {
    const share = shares.get(component.id) ?? 0
    if (gap <= 0 || share <= 0) return []
    const amount = (gap / share) * component.target
    const room = component.target - (totals.get(component.id) ?? 0)
    return amount <= room + TIE ? [{ component, amount }] : []
  })
}

/** The last day each member logged inside the goal, up to today. */
export function lastLogDates(goal: Pick<GoalDetail, 'startDate' | 'endDate' | 'entries'>, today: string): Map<string, string> {
  const end = lastLoggableDate(goal.endDate, today)
  const dates = new Map<string, string>()
  for (const entry of goal.entries) {
    if (entry.date < goal.startDate || entry.date > end) continue
    if (entry.date > (dates.get(entry.userId) ?? '')) dates.set(entry.userId, entry.date)
  }
  return dates
}
