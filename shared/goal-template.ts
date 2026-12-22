import { COMPONENT_PERIODS, type ComponentPeriod } from './api'
import { addDays, isIsoDate } from './dates'
import { LIMITS } from './limits'

/**
 * A goal written into a link, so anything can offer one without the app knowing about it first:
 * `/new?name=Pushup+month&days=30&activity=Pushups|reps|10000|day|1&activity=Run|miles|50|week|1`
 *
 * Each activity is its name, unit, target, how often its personal goal resets, and its share of the goal next to the
 * others. `start=2027-01-01` is optional. Links are public, so everything in one is checked, and a link with anything wrong in it is ignored.
 */
export type GoalTemplate = {
  name: string
  days: number
  /** For a goal tied to the calendar. Any other starts the day it is set up. */
  start: string | null
  activities: { name: string; unit: string; target: number; period: ComponentPeriod; share: number }[]
}

const within = (value: number, max: number) => Number.isFinite(value) && value > 0 && value <= max
const fits = (value: string | undefined, max: number): value is string => !!value && value.length <= max

export function parseGoalTemplate(params: URLSearchParams): GoalTemplate | null {
  const name = params.get('name')?.trim()
  const days = Number(params.get('days'))
  const start = params.get('start')
  const lines = params.getAll('activity')
  if (!fits(name, LIMITS.name) || !Number.isInteger(days) || !within(days, LIMITS.goalDays)) return null
  if (start !== null && !isIsoDate(start)) return null
  if (!lines.length || lines.length > LIMITS.components) return null

  const activities: GoalTemplate['activities'] = []
  for (const line of lines) {
    const [activity, unit, target, period, share = '1'] = line.split('|').map((part) => part.trim())
    const knownPeriod = COMPONENT_PERIODS.find((p) => p === period)
    if (!fits(activity, LIMITS.name) || !fits(unit, LIMITS.unit) || !knownPeriod) return null
    if (!within(Number(target), LIMITS.target) || !within(Number(share), LIMITS.amount)) return null
    activities.push({ name: activity, unit, target: Number(target), period: knownPeriod, share: Number(share) })
  }
  return { name, days, start, activities }
}

/**
 * The dates to suggest. A goal tied to the calendar keeps its end date when it is set up late, and starts today, because
 * nobody can log for days already gone. Once it would be over, it is like any other.
 */
export function templateDates({ days, start }: GoalTemplate, today: string) {
  const end = start && addDays(start, days - 1)
  if (!start || !end || end < today) return { startDate: today, endDate: addDays(today, days - 1) }
  return { startDate: start < today ? today : start, endDate: end }
}
