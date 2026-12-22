import { formatEach, formatNumber } from '../lib/goals'
import { live, positive, show } from './fields'

const days = (n: number) => `${formatNumber(n)} ${n === 1 ? 'day' : 'days'}`

const finishDay = (day: number, length: number) =>
  `Day ${formatNumber(day)}, ${day > length ? `${days(day - length)} late` : day === length ? 'just in time' : `${days(length - day)} early`}`

live('calculator', () => {
  const [target, length, day, people] = ['target', 'days', 'day', 'people'].map(positive)
  // Nothing done yet is a fair answer, so this one may be zero.
  const done = (document.getElementById('done') as HTMLInputElement).valueAsNumber
  if (!(done >= 0) || !Number.isFinite(target + people) || !(day <= length)) {
    for (const id of ['status', 'finish', 'needed', 'original']) show(id, '–')
    return
  }
  const ahead = Math.round((done / target - day / length) * length * 10) / 10
  const daysLeft = length - day
  const left = target - done
  show('status', left <= 0 ? 'Finished' : ahead === 0 ? 'Right on pace' : `${days(Math.abs(ahead))} ${ahead > 0 ? 'ahead' : 'behind'}`)
  show('finish', left <= 0 ? 'Done' : done === 0 ? 'Not at this pace' : finishDay(Math.ceil((target * day) / done), length))
  show('needed', left <= 0 ? 'Nothing' : daysLeft === 0 ? 'No days left' : `${formatEach(left / daysLeft / people)} a day each`)
  show('original', `${formatEach(target / length / people)} a day each`)
})
