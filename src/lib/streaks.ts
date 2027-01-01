import type { Component, ComponentPeriod, GoalDetail, GoalStreaks, Member, PackedTotals, StreakTargets } from '$shared/api'
import { addDays, daysBetween, lastLoggableDate, todayIn } from '$shared/dates'
import { componentPeriodRange, periodTarget } from './personal-goals'
import { type Credited, creditedTotals, dateRange, type GoalWindow, type MemberScore, memberScores } from './progress'

export const STREAK_FROM = 3
export const STREAK_MAX = 10
const BONUS_PER_DAY = 0.05
const EPSILON = 1e-9
/** Shortest first. */
const PERIODS: ComponentPeriod[] = ['day', 'week', 'month']

/** What a log is worth on the leaderboard after this many completed days in a row. */
export const streakMultiplier = (days: number) => (days < STREAK_FROM ? 1 : 1 + Math.min(days, STREAK_MAX) * BONUS_PER_DAY)

const later = (a: string, b: string) => (a > b ? a : b)
const earlier = (a: string, b: string) => (a < b ? a : b)

/**
 * Adds the targets of every period that has opened since the last save. Until a period closes its target can still go
 * down, like when someone joins, so nobody has to do more than the app is showing them. It never goes up.
 * `through` is the last day to cover. Returns null when there is nothing new to save.
 */
export function extendStreakTargets(
  goal: GoalWindow & { components: Pick<Component, 'id' | 'target' | 'period'>[] },
  packed: PackedTotals[],
  { from, judgedFrom, targets }: GoalStreaks,
  members: number,
  through: string,
  open: boolean,
): StreakTargets | null {
  const last = earlier(goal.endDate, through)
  const next: StreakTargets = {}
  let changed = false
  for (const component of goal.components) {
    const { id, period } = component
    const since = judgedFrom[id]
    const saved = { ...targets[id] }
    next[id] = saved
    for (const other of PERIODS) {
      const rows = saved[other]
      if (!since || other === period || !rows) continue
      // The schedule changed while these were open, so the new one takes over.
      const closed = Object.entries(rows).filter(([start]) => addDays(start, componentPeriodRange(other, start).days) <= since)
      if (closed.length === Object.keys(rows).length) continue
      saved[other] = Object.fromEntries(closed)
      changed = true
    }
    const rows = { ...saved[period] }
    saved[period] = rows
    const lastSaved = Object.keys(rows).sort().at(-1) ?? ''
    for (let date = later(later(goal.startDate, from), later(since ?? '', lastSaved)); date <= last; ) {
      const range = componentPeriodRange(period, date)
      const end = addDays(range.start, range.days)
      const known = rows[range.start]
      if (known === undefined || (open && end > through)) {
        const first = daysBetween(goal.startDate, later(range.start, goal.startDate))
        const before = packed.reduce((sum, row) => (row.componentId === id ? row.amounts.reduce((n, amount, i) => (row.days[i] < first ? n + amount : n), sum) : sum), 0)
        const target = periodTarget(goal, component, date, members, before)
        if (known === undefined || target < known) {
          rows[range.start] = target
          changed = true
        }
      }
      date = end
    }
  }
  return changed ? next : null
}

/** One activity's target over one day, week or month of the goal. */
type Duty = { componentId: string; period: ComponentPeriod; first: string; last: string; target: number; addedPartway: boolean }

function dutiesOf(goal: StreakGoal): Duty[] {
  const { targets, judgedFrom } = goal.streaks!
  return goal.components.flatMap(({ id }) =>
    PERIODS.flatMap((period) =>
      Object.entries(targets[id]?.[period] ?? {}).flatMap(([start, target]) => {
        const first = later(start, goal.startDate)
        const last = earlier(addDays(start, componentPeriodRange(period, start).days - 1), goal.endDate)
        // No target means the group had already finished this activity.
        return target > 0 && first <= last ? [{ componentId: id, period, first, last, target, addedPartway: !!judgedFrom[id] && judgedFrom[id] >= first && judgedFrom[id] <= last }] : []
      }),
    ),
  )
}

type StreakGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'totals' | 'reachedOn' | 'streaks'>

export type Streak = {
  /** Completed days in a row, with today once it is done. */
  days: number
  /** What today's logs are worth. */
  multiplier: number
  /** What a day's logs are worth. */
  multiplierOn: (date: string) => number
}

/**
 * Everyone's streak. A day counts once its daily targets are met, and a weekly or monthly target only matters on the last
 * day of its period, when missing it starts the streak over. With no daily activity left, days count once the shortest
 * period they are in has its target met, so waiting for a deadline does not build a streak.
 */
export function memberStreaks(goal: StreakGoal, members: Pick<Member, 'id' | 'joinedAt'>[], today: string, timeZone: string): Map<string, Streak> {
  if (!goal.streaks || today < goal.startDate) return new Map()
  const { from } = goal.streaks
  const duties = dutiesOf(goal)
  const days = dateRange(goal.startDate, lastLoggableDate(goal.endDate, today)).map((date) => ({
    date,
    active: duties.filter((duty) => duty.first <= date && duty.last >= date),
  }))
  const logged = new Map<string, number>()
  for (const { userId, componentId, date, amount } of goal.totals) logged.set(`${userId}\n${componentId}\n${date}`, amount)

  return new Map(
    members.map(({ id, joinedAt }) => {
      const joined = todayIn(timeZone, new Date(joinedAt))
      const done = new Map<Duty, number>()
      const before = new Map<string, number>()
      let streak = 0
      /** Days waiting for their period's target. */
      let waiting = 0
      for (const { date, active } of days) {
        for (const duty of active) done.set(duty, (done.get(duty) ?? 0) + (logged.get(`${id}\n${duty.componentId}\n${date}`) ?? 0))
        if (date < from) continue
        before.set(date, streak)
        const finishedOn = (duty: Duty) => goal.reachedOn[duty.componentId] ?? '9999'
        const isMet = (duty: Duty) => done.get(duty)! + EPSILON >= duty.target || finishedOn(duty) <= date
        // Nobody can miss a period they, or the activity, only got part of.
        const isPartial = ({ period, first, last, addedPartway }: Duty) =>
          addedPartway || (joined <= last && (period === 'day' ? joined === first : joined > first))
        const live = active.filter((duty) => finishedOn(duty) >= date)
        if (!live.length) continue
        const binding = live.filter((duty) => !isPartial(duty))
        const judged = binding.length ? binding : live
        const shortest = PERIODS.find((period) => judged.some((duty) => duty.period === period))
        const pace = judged.filter((duty) => duty.period === shortest)
        waiting++
        if (pace.every(isMet)) {
          streak += waiting
          waiting = 0
        } else if (pace.some((duty) => duty.last === date)) waiting = 0
        if (date < today && binding.some((duty) => duty.last === date && !isMet(duty))) {
          streak = 0
          waiting = 0
        }
      }
      const multiplierOn = (date: string) => streakMultiplier(before.get(date) ?? 0)
      return [id, { days: streak, multiplier: multiplierOn(today), multiplierOn }]
    }),
  )
}

/** `contribution` is real progress. `points` adds the streak bonus, and is what the overall leaderboard ranks by. */
export type LeaderboardScore = MemberScore & { bonus: number; points: number }

/** Scores for the overall leaderboard, which are plain contributions in a goal without streaks. */
export function leaderboardScores(
  goal: StreakGoal,
  members: Member[],
  today: string,
  timeZone: string,
  {
    credited = creditedTotals(goal),
    streaks = memberStreaks(goal, members, today, timeZone),
  }: { credited?: Pick<Credited, 'userId' | 'componentId' | 'date' | 'amount' | 'contribution'>[]; streaks?: Map<string, Streak> } = {},
): LeaderboardScore[] {
  const bonuses = new Map<string, number>()
  for (const { userId, date, contribution } of credited) {
    const extra = contribution * ((streaks.get(userId)?.multiplierOn(date) ?? 1) - 1)
    bonuses.set(userId, (bonuses.get(userId) ?? 0) + extra)
  }
  return memberScores(members, goal.components, credited).map((score) => {
    const bonus = bonuses.get(score.member.id) ?? 0
    return { ...score, bonus, points: score.contribution + bonus }
  })
}
