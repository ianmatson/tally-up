import { NEW_GOAL_URL } from './app'

export type Period = 'day' | 'week' | 'month'
export type Activity = { name: string; unit: string; target: number; period: Period }
export type Goal = { goalName: string; days: number; start?: string; people: number; activities: Activity[] }

/** Group sizes every sample goal is worked out for. */
export const GROUP_SIZES = [2, 4, 6, 10, 20]

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
export const formatNumber = (n: number) => numberFormat.format(n)
/** People round reps up in their heads and count miles in tenths. */
export const formatEach = (n: number) => numberFormat.format(n >= 10 ? Math.round(n) : n)

/** Round enough to read well, but close enough that two Ironmans stay 224 miles of cycling. */
const roundTarget = (n: number) => Number(n.toPrecision(3))

/** The same effort from each person, for a group of a different size. */
export const scaleGoal = <T extends Goal>(goal: T, people: number): T =>
  people === goal.people ? goal : { ...goal, people, activities: goal.activities.map((a) => ({ ...a, target: roundTarget((a.target / goal.people) * people) })) }

/** One person's even share: reps a day, or miles a week for anything not done daily. */
export function eachPerson({ target, period }: Activity, { people, days }: Goal) {
  const daily = target / people / days
  return period === 'day' ? { amount: daily, per: 'day' } : { amount: daily * 7, per: 'week' }
}

/** Opens the goal in the app, filled in. The app reads this in shared/goal-template.ts. */
export function goalUrl({ goalName, days, start, activities }: Goal) {
  const params = new URLSearchParams({ name: goalName, days: String(days) })
  if (start) params.set('start', start)
  for (const { name, unit, target, period } of activities) params.append('activity', [name, unit, target, period, 1].join('|'))
  return `${NEW_GOAL_URL}?${params}`
}
