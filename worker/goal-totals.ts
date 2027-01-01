import type { Component, GoalStreaks, SavedTotals, StreakTargets } from '../shared/api'
import { groupBy } from '../shared/collections'
import { todayIn } from '../shared/dates'
import { type LogLine, packTotals, totalLogs } from '../src/lib/goal-totals'
import { extendStreakTargets } from '../src/lib/streaks'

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

export type GoalScores = { startDate: string; endDate: string; components: Component[]; saved: SavedTotals; streaks?: GoalStreaks }

const STREAKS_SQL = `SELECT go.id, go.streaks_from AS startsOn, go.archived_at AS archivedAt, g.timezone, t.targets,
  (SELECT COUNT(*) FROM memberships WHERE group_id = g.id) AS members,
  (SELECT json_group_object(id, judged_from) FROM components WHERE goal_id = go.id AND judged_from IS NOT NULL) AS judgedFrom
  FROM goals go JOIN groups g ON g.id = go.group_id LEFT JOIN streak_targets t ON t.goal_id = go.id
  WHERE go.streaks_from IS NOT NULL AND go.id IN (SELECT value FROM json_each(?))`

type StreakRow = { id: string; startsOn: string; archivedAt: number | null; timezone: string; targets: string | null; members: number; judgedFrom: string }

// Two people can open a goal at once. Whoever saves second loses, and the next read adds what is still missing.
const SAVE_STREAKS_SQL = `INSERT INTO streak_targets (goal_id, targets) SELECT id, ?2 FROM goals WHERE id = ?1 AND streaks_from = ?4
  ON CONFLICT (goal_id) DO UPDATE SET targets = excluded.targets WHERE streak_targets.targets IS ?3`

/** A goal's streak targets, with any period that opened since they were last saved. */
function goalStreaks(db: D1Database, row: StreakRow, goal: GoalScores, inBackground: (work: Promise<unknown>) => void): GoalStreaks {
  const streaks: GoalStreaks = {
    from: row.startsOn,
    judgedFrom: JSON.parse(row.judgedFrom) as Record<string, string>,
    targets: row.targets ? (JSON.parse(row.targets) as StreakTargets) : {},
  }
  const through = todayIn(row.timezone, row.archivedAt === null ? undefined : new Date(row.archivedAt))
  const targets = extendStreakTargets(goal, goal.saved.totals, streaks, row.members, through, row.archivedAt === null)
  if (!targets) return streaks
  inBackground(db.prepare(SAVE_STREAKS_SQL).bind(row.id, JSON.stringify(targets), row.targets, row.startsOn).run())
  return { ...streaks, targets }
}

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
  const [components, saved, streaks] = await db.batch([COMPONENTS_SQL, SAVED_SQL, STREAKS_SQL].map((sql) => db.prepare(sql).bind(ids)))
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
  const streakRows = new Map((streaks.results as StreakRow[]).map((row) => [row.id, row]))
  return new Map(
    scores.flatMap(([id, goal]): [string, GoalScores][] => {
      const row = streakRows.get(id)
      if (!goal) return []
      return [[id, row ? { ...goal, streaks: goalStreaks(db, row, goal, inBackground) } : goal]]
    }),
  )
}

/** Saves the running goals' streak targets as they stand, before a change that would raise them. */
export async function keepStreakTargets(db: D1Database, goalIdsSql: string, ...args: string[]) {
  const { results } = await db.prepare(`SELECT id FROM goals WHERE streaks_from IS NOT NULL AND archived_at IS NULL AND ${goalIdsSql}`).bind(...args).all<{ id: string }>()
  if (!results.length) return
  const saves: Promise<unknown>[] = []
  await goalScores(db, results.map((goal) => goal.id), (work) => saves.push(work))
  await Promise.all(saves)
}
