import type { CommentMention, CrewStats, Entry, EntryAmount, EntryPage } from '../shared/api'
import { COMMENTS_SQL, NOTE_RUNS_SQL, noteStatuses, threads, type CommentRow, type NoteRunRow } from './comments'
import { NOTE_MENTIONS_COLUMN } from './entries'
import { PHOTO_PATH } from './photos'
import { badRequest } from './validate'

const PAGE_SIZE = 30
const NEWEST_FIRST = 'e.date DESC, e.occurred_at DESC, e.created_at DESC, e.id DESC'

type EntryRow = Omit<Entry, 'amounts' | 'reactions' | 'comments'> & { mentionsJson: string }
/** Which logs to load: `from` is everything after SELECT, in terms of `entries e`. */
type Selection = { from: string; values: (string | number)[] }

function entryStatements(db: D1Database, { from, values }: Selection, order: string) {
  const ids = `(SELECT e.id FROM entries e ${from})`
  const read = (sql: string) => db.prepare(sql).bind(...values)
  return [
    read(`SELECT e.id, e.user_id AS userId, e.date, e.note, e.occurred_at AS occurredAt, e.created_at AS createdAt,
        '${PHOTO_PATH}' || p.key AS photoUrl, ${NOTE_MENTIONS_COLUMN}
      FROM entries e LEFT JOIN photos p ON p.entry_id = e.id WHERE e.id IN ${ids} ORDER BY ${order}`),
    read(`SELECT a.entry_id AS entryId, a.component_id AS componentId, a.amount
      FROM entry_amounts a JOIN components c ON c.id = a.component_id WHERE a.entry_id IN ${ids} ORDER BY c.position`),
    read(`SELECT r.entry_id AS entryId, r.emoji, r.user_id AS userId FROM reactions r WHERE r.entry_id IN ${ids} ORDER BY r.created_at`),
    read(`${COMMENTS_SQL} WHERE e.id IN ${ids} ORDER BY c.created_at`),
    read(`${NOTE_RUNS_SQL} WHERE e.id IN ${ids}`),
  ]
}

function toEntries([entries, amounts, reactions, comments, noteRuns]: D1Result[]): Entry[] {
  const amountsByEntry = new Map<string, EntryAmount[]>()
  for (const { entryId, ...line } of amounts.results as (EntryAmount & { entryId: string })[]) {
    amountsByEntry.set(entryId, [...(amountsByEntry.get(entryId) ?? []), line])
  }
  const reactionsByEntry = new Map<string, Map<string, string[]>>()
  for (const { entryId, emoji, userId } of reactions.results as { entryId: string; emoji: string; userId: string }[]) {
    const byEmoji = reactionsByEntry.get(entryId) ?? new Map<string, string[]>()
    byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), userId])
    reactionsByEntry.set(entryId, byEmoji)
  }
  const commentsByEntry = threads(comments.results as CommentRow[])
  const statuses = noteStatuses(noteRuns.results as NoteRunRow[])
  return (entries.results as EntryRow[]).map(({ mentionsJson, ...entry }) => ({
    ...entry,
    ...(mentionsJson !== '[]' && { noteMentions: JSON.parse(mentionsJson) as CommentMention[] }),
    ...(statuses.has(entry.id) && { commissionerStatus: statuses.get(entry.id) }),
    amounts: amountsByEntry.get(entry.id) ?? [],
    reactions: [...(reactionsByEntry.get(entry.id) ?? [])].map(([emoji, userIds]) => ({ emoji, userIds })),
    comments: commentsByEntry.get(entry.id) ?? [],
  }))
}

/** Every log of a goal, latest saved first. Only for apps left open since before the feed came in pages. */
export const allEntries = async (db: D1Database, goalId: string): Promise<Entry[]> =>
  toEntries(await db.batch(entryStatements(db, { from: 'WHERE e.goal_id = ?', values: [goalId] }, 'e.created_at DESC')))

// The last log of a page rather than a row count, so logs added or deleted in between never repeat or skip one.
const cursorOf = (entry: Entry) => [entry.date, entry.occurredAt, entry.createdAt, entry.id].join('~')

function parseCursor(cursor: string): (string | number)[] {
  const [, date, occurredAt, createdAt, id] = /^(\d{4}-\d\d-\d\d)~(\d{1,16})~(\d{1,16})~([\w-]{1,64})$/.exec(cursor) ?? badRequest('That page does not exist')
  return [date, Number(occurredAt), Number(createdAt), id]
}

/** A page of a goal's logs, newest first: everyone's, or one member's. */
export async function entryPage(db: D1Database, goalId: string, memberId: string | undefined, cursor: string | undefined): Promise<EntryPage> {
  const where = ['e.goal_id = ?']
  const values: (string | number)[] = [goalId]
  if (memberId) {
    where.push('e.user_id = ?')
    values.push(memberId)
  }
  if (cursor) {
    where.push('(e.date, e.occurred_at, e.created_at, e.id) < (?, ?, ?, ?)')
    values.push(...parseCursor(cursor))
  }
  // One more than a page, to know whether another follows.
  const from = `WHERE ${where.join(' AND ')} ORDER BY ${NEWEST_FIRST} LIMIT ${PAGE_SIZE + 1}`
  const found = toEntries(await db.batch(entryStatements(db, { from, values }, NEWEST_FIRST)))
  const entries = found.slice(0, PAGE_SIZE)
  return { entries, next: found.length > PAGE_SIZE ? cursorOf(entries.at(-1)!) : null }
}

/** One log, with what the group had logged earlier that day, which is what an edit is previewed against. */
export async function singleEntry(db: D1Database, goalId: string, entryId: string): Promise<Entry | null> {
  const [earlier, ...rows] = await db.batch([
    db
      .prepare(
        `SELECT a.component_id AS componentId, SUM(a.amount) AS amount FROM entries mine
         JOIN entries e ON e.goal_id = mine.goal_id AND e.date = mine.date
           AND (e.occurred_at, e.created_at, e.id) < (mine.occurred_at, mine.created_at, mine.id)
         JOIN entry_amounts a ON a.entry_id = e.id WHERE mine.id = ? GROUP BY a.component_id`,
      )
      .bind(entryId),
    ...entryStatements(db, { from: 'WHERE e.goal_id = ? AND e.id = ?', values: [goalId, entryId] }, 'e.id'),
  ])
  const [entry] = toEntries(rows)
  return entry ? { ...entry, earlier: Object.fromEntries((earlier.results as EntryAmount[]).map((line) => [line.componentId, line.amount])) } : null
}

const CREW_SQL: Record<keyof CrewStats, string> = {
  postsCommentedOn: `SELECT c.user_id AS userId, COUNT(DISTINCT c.entry_id) AS n FROM counted e JOIN comments c ON c.entry_id = e.id
    WHERE c.user_id != e.user_id GROUP BY c.user_id`,
  emojisUsed: `SELECT r.user_id AS userId, COUNT(DISTINCT r.emoji) AS n FROM counted e JOIN reactions r ON r.entry_id = e.id
    WHERE r.user_id != e.user_id GROUP BY r.user_id`,
  postsReactedTo: `SELECT r.user_id AS userId, COUNT(DISTINCT r.entry_id) AS n FROM counted e JOIN reactions r ON r.entry_id = e.id
    WHERE r.user_id != e.user_id GROUP BY r.user_id`,
  fans: `SELECT e.user_id AS userId, COUNT(DISTINCT r.user_id) AS n FROM counted e JOIN reactions r ON r.entry_id = e.id
    WHERE r.user_id != e.user_id GROUP BY e.user_id`,
  photoDays: `SELECT e.user_id AS userId, COUNT(DISTINCT e.date) AS n FROM counted e JOIN photos p ON p.entry_id = e.id GROUP BY e.user_id`,
}

/** Who commented, reacted and posted photos most, for the awards in a finished goal's recap. */
export async function crewStats(db: D1Database, goalId: string): Promise<CrewStats> {
  const metrics = Object.keys(CREW_SQL) as (keyof CrewStats)[]
  const results = await db.batch<{ userId: string; n: number }>(
    metrics.map((metric) =>
      db
        .prepare(
          `WITH counted AS (SELECT e.id, e.user_id, e.date FROM goals go JOIN entries e ON e.goal_id = go.id AND e.date BETWEEN go.start_date AND go.end_date WHERE go.id = ?)
           ${CREW_SQL[metric]}`,
        )
        .bind(goalId),
    ),
  )
  return Object.fromEntries(metrics.map((metric, i) => [metric, Object.fromEntries(results[i].results.map(({ userId, n }) => [userId, n]))])) as CrewStats
}
