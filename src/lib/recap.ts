import type { GoalDetail } from '$shared/api'
import { creditEntries } from './progress'

function leaders(values: Map<string, number>) {
  let best = 0
  for (const value of values.values()) best = Math.max(best, value)
  const ids = [...values].filter(([, value]) => value > 0 && Math.abs(value - best) < 1e-6).map(([id]) => id)
  return { ids, value: best }
}

export function challengeRecap(goal: Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'entries'>) {
  const byMember = new Map<string, number>()
  const byDay = new Map<string, number>()
  const active = new Map<string, Set<string>>()
  const totals = new Map<string, number>()
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  let completedOn: string | null = null
  const lines = creditEntries(goal).sort((a, b) => a.date.localeCompare(b.date))
  for (const { date, componentId, amount, userId, contribution } of lines) {
    if (!active.has(userId)) active.set(userId, new Set())
    active.get(userId)!.add(date)
    byMember.set(userId, (byMember.get(userId) ?? 0) + contribution)
    byDay.set(date, (byDay.get(date) ?? 0) + contribution)
    const total = (totals.get(componentId) ?? 0) + amount
    totals.set(componentId, total)
    const target = targets.get(componentId)
    if (target !== undefined && Math.round(total * 1e6) / 1e6 >= target) targets.delete(componentId)
    if (!targets.size && !completedOn) completedOn = date
  }
  return {
    completedOn,
    activeDays: byDay.size,
    contributors: active.size,
    mvp: leaders(byMember),
    consistent: leaders(new Map([...active].map(([id, dates]) => [id, dates.size]))),
    bestDay: leaders(byDay),
  }
}
