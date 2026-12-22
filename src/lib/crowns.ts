import type { GoalDetail } from '$shared/api'
import { groupBy } from '$shared/collections'
import { addDays, lastLoggableDate } from '$shared/dates'
import { componentPeriodRange } from '$lib/personal-goals'
import { type Credited, creditedTotals } from '$lib/progress'

export type CrownTally = { total: number; overall: number; byComponent: Map<string, number> }

const TIE_PRECISION = 1e12

export type Standing = { userIds: string[]; contribution: number }

function placesOf(days: Credited[]): Standing[] {
  const totals = new Map<string, number>()
  for (const { userId, contribution } of days) totals.set(userId, (totals.get(userId) ?? 0) + contribution)
  const places = new Map<number, string[]>()
  for (const [userId, total] of totals) {
    const rounded = Math.round(total * TIE_PRECISION)
    if (rounded > 0) places.set(rounded, [...(places.get(rounded) ?? []), userId])
  }
  return [...places]
    .sort(([a], [b]) => b - a)
    .map(([rounded, userIds]) => ({ userIds, contribution: rounded / TIE_PRECISION }))
}

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' })

/**
 * Today's crown race from the viewer's side: who leads and how far the viewer is from the lead.
 * `nameOf` should return "You" for the viewer.
 */
export function crownStatus(places: Standing[], userId: string, nameOf: (id: string) => string, format: (amount: number) => string): string | null {
  const [first, second] = places
  if (!first) return null
  const names = ({ userIds }: Standing) => listFormat.format(userIds.map(nameOf))
  const mine = places.find((place) => place.userIds.includes(userId))?.contribution ?? 0
  const behind = ` · you're ${format(first.contribution - mine)} behind`
  if (first.userIds.length > 1) return `${names(first)} tied${first.userIds.includes(userId) ? '' : behind}`
  if (first.userIds[0] !== userId) return `${names(first)} leads${behind}`
  return second ? `You lead ${names(second)} by ${format(first.contribution - second.contribution)}` : 'You lead'
}

type CrownGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'totals'>

/** Today's overall race, and each activity's race over its own period (day, Monday-based week or month) so far. */
export function currentStandings(goal: CrownGoal, today: string) {
  const counted = creditedTotals(goal).filter((d) => d.contribution > 0 && d.date <= today)
  return {
    overall: placesOf(counted.filter((d) => d.date === today)),
    byComponent: new Map(
      goal.components.map((c) => {
        const { start } = componentPeriodRange(c.period, today)
        return [c.id, placesOf(counted.filter((d) => d.componentId === c.id && d.date >= start))]
      }),
    ),
  }
}

/**
 * Each day's top contributor earns one overall crown. An activity's sole leader earns one crown per day
 * in its calendar period once the period or goal ends.
 */
export function crownHistory(goal: CrownGoal, today: string) {
  const lastAwardedDay = lastLoggableDate(goal.endDate, addDays(today, -1))
  const counted = creditedTotals(goal).filter((d) => d.contribution > 0)

  const awards: { userId: string; componentId: string | null; start: string; count: number; places: Standing[] }[] = []
  for (const [date, day] of groupBy(counted.filter((d) => d.date <= lastAwardedDay), (d) => d.date)) {
    const places = placesOf(day)
    if (places[0]?.userIds.length === 1) awards.push({ userId: places[0].userIds[0], componentId: null, start: date, count: 1, places })
  }
  for (const component of goal.components) {
    const activity = counted.filter((d) => d.componentId === component.id)
    for (const [start, period] of groupBy(activity, (d) => componentPeriodRange(component.period, d.date).start)) {
      const { days } = componentPeriodRange(component.period, start)
      const lastDay = [addDays(start, days - 1), goal.endDate].sort()[0]
      const places = placesOf(period)
      if (lastDay > lastAwardedDay || places[0]?.userIds.length !== 1) continue
      awards.push({ userId: places[0].userIds[0], componentId: component.id, start, count: days, places })
    }
  }
  return awards
}

export function crownTallies(goal: CrownGoal, today: string): Map<string, CrownTally> {
  const tallies = new Map<string, CrownTally>()
  for (const { userId, componentId, count } of crownHistory(goal, today)) {
    const tally = tallies.get(userId) ?? { total: 0, overall: 0, byComponent: new Map<string, number>() }
    tally.total += count
    if (componentId === null) tally.overall += count
    else tally.byComponent.set(componentId, (tally.byComponent.get(componentId) ?? 0) + count)
    tallies.set(userId, tally)
  }
  return tallies
}
