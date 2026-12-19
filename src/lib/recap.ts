import type { Component, GoalDetail } from '$shared/api'
import { addDays, daysBetween } from '$shared/dates'
import { formatAmount } from '$shared/units'
import { formatDate, formatNumber, formatShare } from './format'
import { personalTarget } from './personal-goals'
import { creditEntries, dateRange, type CreditedEntry } from './progress'
import { score } from './scorecard'

function leaders(values: Map<string, number>) {
  let best = 0
  for (const value of values.values()) best = Math.max(best, value)
  const ids = [...values].filter(([, value]) => value > 0 && Math.abs(value - best) < 1e-6).map(([id]) => id)
  return { ids, value: best }
}

export function crewAwards(goal: Pick<GoalDetail, 'startDate' | 'endDate' | 'entries'>) {
  const comments = new Map<string, Set<string>>()
  const emojis = new Map<string, Set<string>>()
  const reactedPosts = new Map<string, Set<string>>()
  const fans = new Map<string, Set<string>>()
  const photoDays = new Map<string, Set<string>>()

  function record(metric: Map<string, Set<string>>, id: string, value: string) {
    const values = metric.get(id) ?? new Set<string>()
    values.add(value)
    metric.set(id, values)
  }

  for (const entry of goal.entries) {
    if (entry.date < goal.startDate || entry.date > goal.endDate) continue
    if (entry.photoUrl) record(photoDays, entry.userId, entry.date)
    for (const { userId } of entry.comments) {
      if (userId && userId !== entry.userId) record(comments, userId, entry.id)
    }
    for (const { emoji, userIds } of entry.reactions) {
      for (const id of userIds) {
        if (id === entry.userId) continue
        record(emojis, id, emoji)
        record(reactedPosts, id, entry.id)
        record(fans, entry.userId, id)
      }
    }
  }

  const countLabel = (count: number, singular: string, plural: string) =>
    `${formatNumber(count)} ${count === 1 ? singular : plural}`
  const awards = [
    { name: 'The Chatterbox', metric: comments, detail: (n: number) => `Commented on ${countLabel(n, 'teammate post', 'different teammate posts')}` },
    { name: 'The Emoji Spammer', metric: emojis, detail: (n: number) => `Reacted with ${countLabel(n, 'emoji', 'different emojis')}` },
    { name: 'The Hype Man', metric: reactedPosts, detail: (n: number) => `Reacted to ${countLabel(n, 'teammate post', 'different teammate posts')}` },
    { name: 'The Fan Favorite', metric: fans, detail: (n: number) => `Got reactions from ${countLabel(n, 'teammate', 'different teammates')}` },
    { name: 'The Paparazzi', metric: photoDays, detail: (n: number) => `Posted workout photos on ${countLabel(n, 'day', 'different days')}` },
  ]
  return awards.flatMap(({ name, metric, detail }) => {
    const { ids, value } = leaders(new Map([...metric].map(([id, values]) => [id, values.size])))
    return ids.length ? [{ name, ids, reason: detail(value) }] : []
  })
}

function longestRun(dates: Set<string>) {
  let longest = 0
  let streak = 0
  let previous: string | undefined
  for (const date of dates) {
    streak = previous && daysBetween(previous, date) === 1 ? streak + 1 : 1
    longest = Math.max(longest, streak)
    previous = date
  }
  return longest
}

type RecapTitle = { name: string; reason: string }

function longestBreak(dates: Set<string>) {
  let longest = 0
  let previous: string | undefined
  for (const date of dates) {
    if (previous) longest = Math.max(longest, daysBetween(previous, date) - 1)
    previous = date
  }
  return longest
}

type RecapGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'entries'>

function dailyFinishers(goal: RecapGoal, lines: CreditedEntry[], members: number, candidates: string[]) {
  const components = new Map<string, Component>(goal.components.filter((c) => c.period === 'day').map((c) => [c.id, c]))
  const stats = new Map(candidates.map((id) => [id, { full: 0, average: 0 }]))
  if (!components.size || !candidates.length) return stats

  const logsByDate = new Map<string, CreditedEntry[]>()
  for (const line of lines) {
    if (!components.has(line.componentId)) continue
    const logs = logsByDate.get(line.date) ?? []
    logs.push(line)
    logsByDate.set(line.date, logs)
  }
  const opening = new Map<string, number>()
  let scheduled = 0
  for (const date of dateRange(goal.startDate, goal.endDate)) {
    const daysLeft = daysBetween(date, goal.endDate) + 1
    const targets = [...components.values()].flatMap((component) => {
      const prior = Math.round((opening.get(component.id) ?? 0) * 1e6) / 1e6
      const target = personalTarget(component.target - prior, members, 1 / daysLeft)
      return target > 0 ? [{ component, target }] : []
    })
    if (!targets.length) break
    scheduled++

    const logged = new Map<string, Map<string, number>>()
    for (const { userId, componentId, amount } of logsByDate.get(date) ?? []) {
      opening.set(componentId, (opening.get(componentId) ?? 0) + amount)
      if (!stats.has(userId)) continue
      const totals = logged.get(userId) ?? new Map<string, number>()
      totals.set(componentId, (totals.get(componentId) ?? 0) + amount)
      logged.set(userId, totals)
    }
    for (const [id, totals] of logged) {
      const rows = targets.map(({ component, target }) => ({
        component, target, logged: Math.round((totals.get(component.id) ?? 0) * 1e6) / 1e6,
      }))
      const result = stats.get(id)!
      if (rows.every((row) => row.logged >= row.target)) result.full++
      result.average += score(rows)
    }
  }
  if (scheduled) for (const result of stats.values()) result.average /= scheduled
  return stats
}

export function challengeRecap(goal: RecapGoal, viewerId?: string, memberCount?: number) {
  const byMember = new Map<string, number>()
  const byDay = new Map<string, number>()
  const active = new Map<string, Set<string>>()
  const dailyByMember = new Map<string, Map<string, number>>()
  const amountsByActivity = new Map(goal.components.map(({ id }) => [id, new Map<string, number>()]))
  const totals = new Map<string, number>()
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  const componentIds = new Set(targets.keys())
  const personalTotals = new Map<string, number>()
  const personalLogs = new Set<string>()
  let completedOn: string | null = null
  const lines = creditEntries(goal).sort((a, b) => a.date.localeCompare(b.date))
  for (const { id, date, componentId, amount, userId, contribution } of lines) {
    if (!componentIds.has(componentId)) continue
    if (userId === viewerId) {
      personalLogs.add(id)
      personalTotals.set(componentId, (personalTotals.get(componentId) ?? 0) + amount)
    }
    if (!active.has(userId)) {
      active.set(userId, new Set())
      dailyByMember.set(userId, new Map())
    }
    active.get(userId)!.add(date)
    const daily = dailyByMember.get(userId)!
    daily.set(date, (daily.get(date) ?? 0) + contribution)
    const activityAmounts = amountsByActivity.get(componentId)!
    activityAmounts.set(userId, (activityAmounts.get(userId) ?? 0) + amount)
    byMember.set(userId, (byMember.get(userId) ?? 0) + contribution)
    byDay.set(date, (byDay.get(date) ?? 0) + contribution)
    const total = (totals.get(componentId) ?? 0) + amount
    totals.set(componentId, total)
    const target = targets.get(componentId)
    if (target !== undefined && Math.round(total * 1e6) / 1e6 >= target) targets.delete(componentId)
    if (!targets.size && !completedOn) completedOn = date
  }
  const personalDates = active.get(viewerId ?? '') ?? new Set<string>()
  const mvp = leaders(byMember)
  const streaks = new Map([...active].map(([id, dates]) => [id, longestRun(dates)]))
  const activeDayCounts = new Map([...active].map(([id, dates]) => [id, dates.size]))
  const consistent = leaders(activeDayCounts)
  const daysByMember = new Map([...dailyByMember].map(([id, daily]) => [id, leaders(daily)]))
  const biggestPush = new Map([...daysByMember].map(([id, day]) => [id, day.value]))
  const titles = new Map<string, RecapTitle>()

  function award(
    name: string,
    candidates: Map<string, number>,
    reason: (id: string, score: number) => string,
  ) {
    const { ids, value } = leaders(new Map([...candidates].filter(([id]) => !titles.has(id))))
    for (const id of ids) titles.set(id, { name, reason: reason(id, value) })
  }

  award('The Pace Setter', new Map(mvp.ids.map((id) => [id, mvp.value])), (_, score) =>
    `Led the group with ${formatShare(score)} of the goal credited`)

  // Measure the lead over the runner-up as a share of the activity target so units are comparable.
  const specialists = []
  for (const component of goal.components) {
    const amounts = [...amountsByActivity.get(component.id)!].sort((a, b) => b[1] - a[1])
    const [first, second] = amounts
    if (!second || titles.has(first[0]) || first[1] - second[1] < 1e-6) continue
    const total = totals.get(component.id)!
    specialists.push({
      id: first[0], component, amount: first[1],
      margin: (first[1] - second[1]) / component.target,
      share: first[1] / total,
    })
  }
  specialists.sort((a, b) => b.margin - a.margin || b.share - a.share
    || a.component.id.localeCompare(b.component.id) || a.id.localeCompare(b.id))
  const specialist = specialists[0]
  if (specialist) {
    const margin = formatNumber(specialist.margin * 100)
    titles.set(specialist.id, {
      name: `The ${specialist.component.name} Specialist`,
      reason: `Led ${specialist.component.name} by ${margin} percentage points of the activity goal (${formatAmount(specialist.amount, specialist.component.unit)} logged)`,
    })
  }

  award('The Metronome', new Map([...streaks].filter(([, days]) => days >= 3)),
    (_, streak) => `Logged ${streak} days in a row`)
  award('The Power Shift', new Map([...biggestPush].filter(([, score]) => score >= 0.05)), (id, score) =>
    `Contributed ${formatShare(score)} of the goal in one day on ${formatDate(daysByMember.get(id)!.ids[0])}`)

  if (memberCount && memberCount > 0) {
    const finishers = dailyFinishers(goal, lines, memberCount, [...active.keys()].filter((id) => !titles.has(id)))
    // A completed day always outweighs the average, which is capped at one.
    const scores = new Map([...finishers].filter(([, result]) => result.full > 0)
      .map(([id, result]) => [id, result.full * 2 + result.average]))
    award('The Daily Finisher', scores, (id) => {
      const { full, average } = finishers.get(id)!
      return `Hit the daily goal ${full} ${full === 1 ? 'time' : 'times'} · ${formatShare(average)} average daily completion`
    })
  }

  const breaks = [...active].map(([id, dates]) => [id, longestBreak(dates)] as const)
  award('The Comeback', new Map(breaks.filter(([, days]) => days >= 7)),
    (_, days) => `Logged again after ${days} days away`)

  const eventDays = daysBetween(goal.startDate, goal.endDate) + 1
  if (eventDays >= 3) {
    const stretchStart = addDays(goal.endDate, 1 - Math.ceil(eventDays / 3))
    const stretchScores = new Map([...dailyByMember].map(([id, daily]) => {
      let score = 0
      for (const [date, credit] of daily) if (date >= stretchStart) score += credit
      return [id, score] as const
    }))
    award('The Home Stretch', new Map([...stretchScores].filter(([, score]) => score >= 0.01)),
      (_, score) => `Contributed ${formatShare(score)} of the group goal in the final third of the event`)
  }
  // Personal highlights use each member's highest activity total relative to its target.
  const personalHighlights = new Map<string, { label: string; fraction: number }>()
  for (const component of goal.components) {
    for (const [id, amount] of amountsByActivity.get(component.id)!) {
      if (titles.has(id)) continue
      const fraction = amount / component.target
      if (fraction <= (personalHighlights.get(id)?.fraction ?? -1)) continue
      personalHighlights.set(id, {
        label: `${component.name} · ${formatAmount(amount, component.unit)}`, fraction,
      })
    }
  }

  const highlightCounts = new Map<string, number>()
  for (const { label } of personalHighlights.values()) {
    highlightCounts.set(label, (highlightCounts.get(label) ?? 0) + 1)
  }
  for (const [id, { label }] of personalHighlights) {
    const days = activeDayCounts.get(id)!
    const dayLabel = `${days} ${days === 1 ? 'day' : 'days'}`
    titles.set(id, {
      name: highlightCounts.get(label)! > 1 ? `${label} · ${dayLabel}` : label,
      reason: `Logged on ${dayLabel} and contributed ${formatShare(byMember.get(id)!)} of the group goal`,
    })
  }

  return {
    personal: {
      logs: personalLogs.size,
      activeDays: personalDates.size,
      longestStreak: streaks.get(viewerId ?? '') ?? 0,
      bestDay: daysByMember.get(viewerId ?? '') ?? { ids: [], value: 0 },
      contribution: byMember.get(viewerId ?? '') ?? 0,
      amounts: personalTotals,
    },
    titles,
    completedOn,
    activeDays: byDay.size,
    contributors: active.size,
    mvp,
    consistent,
    bestDay: leaders(byDay),
  }
}
