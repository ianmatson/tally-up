import type { GoalOutcome, GoalSummary, Member } from '../shared/api'
import { unpackTotals } from '../src/lib/goal-totals'
import { goalOutcome } from '../src/lib/outcome'
import { goalScores } from './goal-totals'

/** Every goal's outcome, from the totals saved for each. */
export async function groupOutcomes(
  db: D1Database,
  group: { timezone: string },
  goals: GoalSummary[],
  members: Member[],
  userId: string,
  inBackground: (work: Promise<unknown>) => void,
  now = new Date(),
): Promise<GoalOutcome[]> {
  const scores = await goalScores(db, goals.map((goal) => goal.id), inBackground)
  return goals.flatMap((goal) => {
    const score = scores.get(goal.id)
    if (!score) return []
    const { saved, ...scored } = score
    return goalOutcome({ ...goal, ...scored, ...saved, totals: unpackTotals(score.startDate, saved.totals) }, members, userId, group.timezone, now)
  })
}
