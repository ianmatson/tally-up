import type { GoalDetail, GoalOutcome, Member } from '$shared/api'
import { dailyGroupProgress, goalProgress, rankBy } from './progress'
import { challengeRecap } from './recap'
import { leaderboardScores } from './streaks'

/** Enough points to draw a goal's shape in a row of the history list, however long the goal ran. */
const TREND_POINTS = 24

function sample(values: number[], points: number): number[] {
  if (values.length <= points) return values
  return Array.from({ length: points }, (_, i) => values[Math.round((i * (values.length - 1)) / (points - 1))])
}

/** How a goal went, or is going: where the group got to, the path it took and where the viewer placed. */
export function goalOutcome(goal: GoalDetail, members: Member[], userId: string, timeZone: string, now: Date): GoalOutcome {
  const progress = goalProgress(goal, timeZone, now)
  const recap = challengeRecap(goal)
  const ranked = rankBy(leaderboardScores(goal, members, progress.today, timeZone), (s) => s.points)
  const mine = ranked.find((r) => r.item.member.id === userId)
  const totalDays = progress.totalDays
  const trend = dailyGroupProgress(goal, progress.today)
  return {
    goalId: goal.id,
    phase: progress.phase,
    fraction: Math.min(1, progress.overallFraction),
    completedOn: progress.complete ? recap.completedOn : null,
    contributors: recap.contributors,
    // Scaled to the part of the goal that has happened, so a goal ten days into thirty draws a third of the way across.
    elapsed: totalDays > 0 ? trend.length / totalDays : 0,
    trend: sample(trend, TREND_POINTS),
    you: mine && progress.phase !== 'upcoming' ? { share: mine.item.contribution, rank: mine.rank, of: ranked.length } : null,
  }
}
