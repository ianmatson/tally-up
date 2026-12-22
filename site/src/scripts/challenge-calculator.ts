import { formatEach, formatNumber, goalUrl } from '../lib/goals'
import { live, positive, show, text } from './fields'

const start = document.getElementById('start') as HTMLAnchorElement

live('calculator', () => {
  const [target, people, days] = ['target', 'people', 'days'].map(positive)
  const activity = text('activity')
  const unit = text('unit')
  const daily = target / people / days
  const usable = Number.isFinite(daily) && Number.isInteger(days) && days <= 366 && !!activity && !!unit
  show('daily', usable ? `${formatEach(daily)} ${unit}` : '–')
  show('weekly', usable ? `${formatEach(daily * 7)} ${unit}` : '–')
  show('missed', usable ? `${formatEach((daily * 7) / 6)} ${unit}` : '–')
  show('group', usable ? `${formatEach(target / days)} ${unit}` : '–')
  start.hidden = !usable
  if (!usable) return
  const goalName = `${formatNumber(target)} ${unit === 'reps' ? activity.toLowerCase() : unit}`.slice(0, 60)
  start.href = goalUrl({ goalName, days, people, activities: [{ name: activity, unit, target, period: unit === 'miles' || unit === 'km' ? 'week' : 'day' }] })
})
