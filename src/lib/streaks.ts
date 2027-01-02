import type { Component, GoalDetail, GoalStreak, Member } from '$shared/api'
import { addDays, daysBetween, lastLoggableDate, todayIn } from '$shared/dates'
import { describeActivity } from '$shared/units'
import { formatDays } from './format'
import { clean, roundUp } from './personal-goals'
import { componentShares, type Credited, creditedTotals, dateRange, type GoalWindow, type MemberScore, memberScores, totalsByComponent } from './progress'
import { gapEquivalents } from './standings'

export const STREAK_FROM = 3
export const STREAK_MAX = 10
const BONUS_PER_DAY = 0.05
const EPSILON = 1e-9

/** What a log is worth on the leaderboard after this many completed days in a row. */
export const streakMultiplier = (days: number) => (days < STREAK_FROM ? 1 : 1 + Math.min(days, STREAK_MAX) * BONUS_PER_DAY)

type StreakGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'totals' | 'reachedOn' | 'streak'>

const later = (a: string, b: string) => (a > b ? a : b)

const shareOn = (shares: GoalStreak['shares'], date: string) => shares[Object.keys(shares).filter((day) => day <= date).sort().at(-1) ?? ''] ?? 0

/** An even share of the goal so far, at the end of each of these days. They start with the goal. */
export function evenLine({ shares }: GoalStreak, days: string[]): number[] {
  let total = 0
  return days.map((date) => (total += shareOn(shares, date)))
}

type LineGoal = GoalWindow & { components: Pick<Component, 'id' | 'target' | 'weight'>[] }

/** What one unit of each activity is worth, as a share of the whole goal. */
function unitWorth(components: LineGoal['components']) {
  const shares = componentShares(components)
  return new Map(components.map(({ id, target }) => [id, shares.get(id)! / target]))
}

/**
 * The line after a goal is edited. Changing targets or adding activities changes what every rep is worth by the same amount,
 * so the line so far is scaled to match and whoever was ahead stays ahead. From tomorrow it rises at its usual rate, spread over the goal's new length.
 */
export function editedStreak({ from, shares }: GoalStreak, before: LineGoal, after: LineGoal, today: string): GoalStreak {
  const length = (goal: GoalWindow) => daysBetween(goal.startDate, goal.endDate) + 1
  const days = Object.keys(shares).sort()
  const next = shares[days.at(-1)!] * (length(before) / length(after))
  // Nothing has counted yet, so it all moves with the goal.
  if (before.startDate > today) return { from: later(after.startDate, today), shares: { [after.startDate]: next } }
  const was = unitWorth(before.components)
  const now = unitWorth(after.components)
  // What doing the old targets is worth after the edit, next to before it. Changing only what activities are worth to
  // each other leaves that alone, so the line stays an even share and the logs are scored at the new rates.
  const kept = before.components.filter(({ id }) => now.has(id))
  const value = (worth: Map<string, number>) => kept.reduce((sum, { id, target }) => sum + target * worth.get(id)!, 0)
  const scale = kept.length ? value(now) / value(was) : 1
  const edited = Object.fromEntries(days.filter((day) => day <= today).map((day) => [day, shares[day] * scale]))
  const tomorrow = addDays(today, 1)
  if (Math.abs(shareOn(edited, tomorrow) - next) > next * EPSILON) edited[tomorrow] = next
  return { from, shares: edited }
}

/** Where a member stands against today's point on their line. `ahead` is a share of the goal, and negative when behind. */
export type LinePosition = { ahead: number; days: number }

export type Streak = {
  /** Days in a row on or ahead of the line, with today once they reach it. */
  days: number
  /** What today's logs are worth. */
  multiplier: number
  /** What a day's logs are worth. */
  multiplierOn: (date: string) => number
  /** Null once the goal is over or the group has finished it. */
  position: LinePosition | null
}

/**
 * Everyone's streak: the days in a row they ended on or ahead of an even share of the goal so far. Any activity counts and
 * extra work carries over, so nobody needs to do every activity, or something every day. Someone who joins partway starts
 * their line that day. Today cannot break a streak until it is over, and neither can the day the group finishes the goal.
 */
export function memberStreaks(
  goal: StreakGoal,
  members: Pick<Member, 'id' | 'joinedAt'>[],
  today: string,
  timeZone: string,
  credited: Pick<Credited, 'userId' | 'date' | 'contribution'>[] = creditedTotals(goal),
): Map<string, Streak> {
  if (!goal.streak || today < goal.startDate) return new Map()
  const { from, shares } = goal.streak
  const lineStart = Object.keys(shares).sort()[0]
  const completedOn = goal.components.map(({ id }) => goal.reachedOn[id] ?? '9999').sort().at(-1) ?? '9999'
  const lastDay = [lastLoggableDate(goal.endDate, today), completedOn].sort()[0]
  const days = dateRange(goal.startDate, lastDay).map((date) => ({ date, share: shareOn(shares, date) }))
  const earned = new Map<string, number>()
  for (const { userId, date, contribution } of credited) {
    const key = `${userId}\n${date}`
    earned.set(key, (earned.get(key) ?? 0) + contribution)
  }

  return new Map(
    members.map(({ id, joinedAt }) => {
      const joined = later(lineStart, todayIn(timeZone, new Date(joinedAt)))
      const before = new Map<string, number>()
      let position: LinePosition | null = null
      let streak = 0
      let line = 0
      let total = 0
      for (const { date, share } of days) {
        total += earned.get(`${id}\n${date}`) ?? 0
        if (date < joined) continue
        line += share
        const onLine = total >= line * (1 - EPSILON)
        if (date === today) position = { ahead: onLine ? Math.max(0, total - line) : total - line, days: (total - line) / share }
        if (date < from) continue
        before.set(date, streak)
        if (onLine) streak++
        else if (date < today && date !== completedOn) streak = 0
      }
      const multiplierOn = (date: string) => streakMultiplier(before.get(date) ?? 0)
      return [id, { days: streak, multiplier: multiplierOn(today), multiplierOn, position }]
    }),
  )
}

/** "1.2 days ahead", rounded so that it never flatters. */
export function describePosition({ ahead, days }: LinePosition): string {
  if (ahead < 0) return `${formatDays(Math.ceil(-days * 10) / 10)} behind`
  const whole = Math.floor(days * 10 + EPSILON) / 10
  return whole > 0 ? `${formatDays(whole)} ahead` : 'On the line'
}

const ACTIVITIES_NAMED = 2

/** What would make up a gap in the goal, like "45 reps pushups or 1.2 miles running, or any mix". */
export function describeGap(goal: Pick<StreakGoal, 'components' | 'totals' | 'reachedOn'>, gap: number): string {
  const open = goal.components.filter(({ id }) => !goal.reachedOn[id])
  // Rounded up, so doing what it says is always enough.
  const amounts = gapEquivalents(gap, open, componentShares(goal.components), totalsByComponent(goal.totals))
    .slice(0, ACTIVITIES_NAMED)
    .map(({ component: { name, unit }, amount }) => describeActivity([{ name, unit, amount: roundUp(clean(amount)) }]))
  if (!amounts.length) return 'a mix of what is left'
  return open.length > 1 ? `${amounts.join(' or ')}, or any mix` : amounts[0]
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
