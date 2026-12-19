import type { Component, Entry, EntryAmount, GoalDetail, GoalOutcome, GoalSummary, Member } from '../shared/api'
import { goalOutcome } from '../src/lib/outcome'

const COMPONENTS_SQL = `SELECT c.goal_id AS goalId, c.id, c.name, c.unit, c.target, c.weight, c.period, c.relative_to AS relativeTo, c.ratio
  FROM components c JOIN goals go ON go.id = c.goal_id WHERE go.group_id = ? ORDER BY c.position`

const ENTRIES_SQL = `SELECT e.goal_id AS goalId, e.id, e.user_id AS userId, e.date, e.occurred_at AS occurredAt, e.created_at AS createdAt
  FROM entries e JOIN goals go ON go.id = e.goal_id WHERE go.group_id = ?`

const AMOUNTS_SQL = `SELECT a.entry_id AS entryId, a.component_id AS componentId, a.amount
  FROM entry_amounts a JOIN entries e ON e.id = a.entry_id JOIN goals go ON go.id = e.goal_id WHERE go.group_id = ?`

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(key(row))
    if (group) group.push(row)
    else groups.set(key(row), [row])
  }
  return groups
}

type EntryRow = Pick<Entry, 'id' | 'userId' | 'date' | 'occurredAt' | 'createdAt'> & { goalId: string }

/** Every goal's outcome from three reads, however many goals the group has run. Only what scoring needs is loaded. */
export async function groupOutcomes(
  db: D1Database,
  group: { id: string; timezone: string },
  goals: GoalSummary[],
  members: Member[],
  userId: string,
  now = new Date(),
): Promise<GoalOutcome[]> {
  const [components, entries, amounts] = await db.batch([
    db.prepare(COMPONENTS_SQL).bind(group.id),
    db.prepare(ENTRIES_SQL).bind(group.id),
    db.prepare(AMOUNTS_SQL).bind(group.id),
  ])
  const amountsByEntry = groupBy(amounts.results as (EntryAmount & { entryId: string })[], (a) => a.entryId)
  const componentsByGoal = groupBy(components.results as (Component & { goalId: string })[], (c) => c.goalId)
  const entriesByGoal = groupBy(entries.results as EntryRow[], (e) => e.goalId)
  return goals.map((summary) => {
    const goal: GoalDetail = {
      ...summary,
      components: componentsByGoal.get(summary.id) ?? [],
      entries: (entriesByGoal.get(summary.id) ?? []).map((entry) => ({
        ...entry,
        amounts: amountsByEntry.get(entry.id) ?? [],
        note: null,
        photoUrl: null,
        reactions: [],
        comments: [],
      })),
    }
    return goalOutcome(goal, members, userId, group.timezone, now)
  })
}
