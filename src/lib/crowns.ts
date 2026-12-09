import type { GoalDetail } from '$shared/api'
import { addDays, lastLoggableDate } from '$shared/dates'
import { componentPeriodRange } from '$lib/personal-goals'
import { type CreditedEntry, creditEntries } from '$lib/progress'

export type CrownTally = { total: number; overall: number; byComponent: Map<string, number> }

const TIE_PRECISION = 1e12

export type Standing = { userIds: string[]; contribution: number }

function dayPlaces(entries: CreditedEntry[]): Standing[] {
  const totals = new Map<string, number>()
  for (const entry of entries) totals.set(entry.userId, (totals.get(entry.userId) ?? 0) + entry.contribution)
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

const soleLeader = (entries: CreditedEntry[]) => {
  const [first] = dayPlaces(entries)
  return first?.userIds.length === 1 ? first.userIds[0] : null
}

type CrownGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'entries'>

/** Today's overall race, and each activity's race over its own period (day, Monday-based week or month) so far. */
export function currentStandings(goal: CrownGoal, today: string) {
  const counted = creditEntries(goal).filter((e) => e.contribution > 0 && e.date <= today)
  return {
    overall: dayPlaces(counted.filter((e) => e.date === today)),
    byComponent: new Map(
      goal.components.map((c) => {
        const { start } = componentPeriodRange(c.period, today)
        return [c.id, dayPlaces(counted.filter((e) => e.componentId === c.id && e.date >= start))]
      }),
    ),
  }
}

/**
 * Each day's top contributor earns one overall crown. An activity's sole leader earns one crown per day
 * in its calendar period once the period or goal ends.
 */
export function crownTallies(goal: CrownGoal, today: string): Map<string, CrownTally> {
  const lastAwardedDay = lastLoggableDate(goal.endDate, addDays(today, -1))
  const counted = creditEntries(goal).filter((e) => e.contribution > 0)

  const groupBy = (entries: CreditedEntry[], key: (e: CreditedEntry) => string | null) => {
    const groups = new Map<string, CreditedEntry[]>()
    for (const entry of entries) {
      const k = key(entry)
      if (k !== null) groups.set(k, [...(groups.get(k) ?? []), entry])
    }
    return groups
  }

  const tallies = new Map<string, CrownTally>()
  const awardCrowns = (userId: string, amount: number) => {
    const tally = tallies.get(userId) ?? { total: 0, overall: 0, byComponent: new Map<string, number>() }
    tallies.set(userId, tally)
    tally.total += amount
    return tally
  }

  for (const day of groupBy(counted, (e) => (e.date <= lastAwardedDay ? e.date : null)).values()) {
    const leader = soleLeader(day)
    if (leader) awardCrowns(leader, 1).overall++
  }
  for (const component of goal.components) {
    const periodOf = (e: CreditedEntry) => {
      const { start, days } = componentPeriodRange(component.period, e.date)
      const lastDay = [addDays(start, days - 1), goal.endDate].sort()[0]
      return lastDay <= lastAwardedDay ? start : null
    }
    for (const [start, period] of groupBy(counted.filter((e) => e.componentId === component.id), periodOf)) {
      const leader = soleLeader(period)
      if (!leader) continue
      const { days } = componentPeriodRange(component.period, start)
      const { byComponent } = awardCrowns(leader, days)
      byComponent.set(component.id, (byComponent.get(component.id) ?? 0) + days)
    }
  }
  return tallies
}
