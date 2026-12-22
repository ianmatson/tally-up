import type { Component, SavedTotals } from '../shared/api'
import { groupBy } from '../shared/collections'
import { type LogLine, packTotals, totalLogs } from '../src/lib/goal-totals'

/** Raise this when what `rebuild` saves changes, so totals saved by older code are not used. */
const VERSION = 1
/** D1 takes values up to 2 MB. Totals past that are worked out on every read. */
const MAX_SAVED_LENGTH = 1_900_000

const COMPONENTS_SQL = `SELECT id, name, unit, target, weight, period, relative_to AS relativeTo, ratio, goal_id AS goalId FROM components
  WHERE goal_id IN (SELECT value FROM json_each(?)) ORDER BY position`

const SAVED_SQL = `SELECT go.id, go.start_date AS startDate, go.end_date AS endDate, t.totals FROM goal_totals t JOIN goals go ON go.id = t.goal_id AND go.revision = t.revision
  WHERE t.version = ${VERSION} AND t.goal_id IN (SELECT value FROM json_each(?))`

const LINES_SQL = `SELECT e.id, e.user_id AS userId, a.component_id AS componentId, e.date, a.amount, e.occurred_at AS occurredAt, e.created_at AS createdAt
  FROM entries e JOIN entry_amounts a ON a.entry_id = e.id WHERE e.goal_id = ?`

// Nothing is saved when the goal changed or went away since its logs were read.
const SAVE_SQL = `INSERT INTO goal_totals (goal_id, revision, version, totals)
  SELECT id, revision, ${VERSION}, ?3 FROM goals WHERE id = ?1 AND revision = ?2
  ON CONFLICT (goal_id) DO UPDATE SET revision = excluded.revision, version = excluded.version, totals = excluded.totals`

export type GoalScores = { startDate: string; endDate: string; components: Component[]; saved: SavedTotals }

const withoutGoalId = ({ goalId: _, ...component }: Component & { goalId: string }): Component => component

/** Adds up a goal from its logs. Everything comes from one transaction, so the totals match the goal they are saved for. */
async function rebuild(db: D1Database, goalId: string, inBackground: (work: Promise<unknown>) => void): Promise<GoalScores | null> {
  const [goals, components, lines] = await db.batch([
    db.prepare('SELECT start_date AS startDate, end_date AS endDate, revision FROM goals WHERE id = ?').bind(goalId),
    db.prepare(COMPONENTS_SQL).bind(JSON.stringify([goalId])),
    db.prepare(LINES_SQL).bind(goalId),
  ])
  const goal = goals.results[0] as { startDate: string; endDate: string; revision: number } | undefined
  if (!goal) return null
  const { revision, ...dates } = goal
  const scored = { ...dates, components: (components.results as (Component & { goalId: string })[]).map(withoutGoalId) }
  const { totals, ...rest } = totalLogs(scored, lines.results as LogLine[])
  const saved: SavedTotals = { ...rest, totals: packTotals(dates.startDate, totals) }
  const json = JSON.stringify(saved)
  if (json.length <= MAX_SAVED_LENGTH) inBackground(db.prepare(SAVE_SQL).bind(goalId, revision, json).run())
  return { ...scored, saved }
}

/**
 * What each goal's scores are worked out from. Reads the totals saved since the goal last changed, and adds up the logs
 * of a goal that has none. A goal deleted in the meantime is left out.
 */
export async function goalScores(db: D1Database, goalIds: string[], inBackground: (work: Promise<unknown>) => void): Promise<Map<string, GoalScores>> {
  const ids = JSON.stringify(goalIds)
  const [components, saved] = await db.batch([db.prepare(COMPONENTS_SQL).bind(ids), db.prepare(SAVED_SQL).bind(ids)])
  const componentsByGoal = groupBy(components.results as (Component & { goalId: string })[], (component) => component.goalId)
  const savedByGoal = new Map((saved.results as { id: string; startDate: string; endDate: string; totals: string }[]).map((row) => [row.id, row]))
  const scores = await Promise.all(
    goalIds.map(async (id): Promise<[string, GoalScores | null]> => {
      const row = savedByGoal.get(id)
      if (!row) return [id, await rebuild(db, id, inBackground)]
      const { startDate, endDate, totals } = row
      return [id, { startDate, endDate, components: (componentsByGoal.get(id) ?? []).map(withoutGoalId), saved: JSON.parse(totals) as SavedTotals }]
    }),
  )
  return new Map(scores.filter((score): score is [string, GoalScores] => score[1] !== null))
}
