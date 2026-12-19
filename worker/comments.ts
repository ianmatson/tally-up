import type { Comment, Member } from '../shared/api'
import { memberMentions } from '../shared/social'

export async function createComment(db: D1Database, entryId: string, groupId: string, userId: string, body: string) {
  const comment: Comment = { id: crypto.randomUUID(), userId, body, createdAt: Date.now() }
  const insert = db.prepare('INSERT INTO comments (id, entry_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(comment.id, entryId, userId, body, comment.createdAt)

  // Resolve only against the entry's group. Never accept recipient IDs from the client.
  if (body.includes('@')) {
    const { results } = await db.prepare(`SELECT u.id, u.name FROM memberships m JOIN users u ON u.id=m.user_id
      WHERE m.group_id=?`).bind(groupId).all<Pick<Member, 'id' | 'name'>>()
    const mentions = memberMentions(body, results)
    if (mentions.length) {
      await db.batch([insert, db.prepare(`INSERT INTO comment_mentions (comment_id, group_id, user_id, start_offset, end_offset)
        SELECT ?, ?, json_extract(value, '$.userId'), json_extract(value, '$.start'), json_extract(value, '$.end')
        FROM json_each(?)`).bind(comment.id, groupId, JSON.stringify(mentions))])
      comment.mentions = mentions
      return comment
    }
  }
  await insert.run()
  return comment
}

type ReplyStatus = NonNullable<Comment['commissionerStatus']> | 'answered'

export type CommentRow = {
  id: string
  entryId: string
  /** Null for the Commissioner. */
  userId: string | null
  body: string
  createdAt: number
  replyTo: string | null
  mentionsJson: string
  /** How the Commissioner's run stands, on a comment that tagged it. */
  status: ReplyStatus | null
  /** The reaction a Commissioner comment left on the workout. */
  reaction: string | null
}

// The Commissioner's comments are rows like any other, with no author. `r` is the run a comment started by tagging it.
export const COMMENTS_SQL = `SELECT c.id, c.entry_id AS entryId, c.user_id AS userId, c.body, c.created_at AS createdAt, c.reply_to AS replyTo,
  (SELECT json_group_array(json_object('userId', user_id, 'start', start_offset, 'end', end_offset))
   FROM (SELECT user_id, start_offset, end_offset FROM comment_mentions WHERE comment_id=c.id ORDER BY start_offset)) AS mentionsJson,
  r.status, f.emoji AS reaction
  FROM comments c JOIN entries e ON e.id=c.entry_id LEFT JOIN commissioner_replies r ON r.comment_id=c.id
  LEFT JOIN commissioner_effects f ON f.reply_id=c.id AND f.kind='reaction'`

/** Runs started by a tag in an entry's note that have not produced a comment. */
export type NoteRunRow = { entryId: string; status: Exclude<ReplyStatus, 'answered'>; createdAt: number }
export const NOTE_RUNS_SQL = `SELECT r.entry_id AS entryId, r.status, r.created_at AS createdAt
  FROM commissioner_replies r JOIN entries e ON e.id=r.entry_id AND r.status!='answered'`

const STALE_AFTER_MS = 30_000
const liveStatus = (status: Exclude<ReplyStatus, 'answered'>, createdAt: number, now: number) =>
  status === 'pending' && now - createdAt > STALE_AFTER_MS ? 'unavailable' : status

/** Where the Commissioner stands on each note that tagged it and has no reply yet. */
export function noteStatuses(rows: NoteRunRow[], now = Date.now()) {
  return new Map(rows.map(({ entryId, status, createdAt }) => [entryId, liveStatus(status, createdAt, now)]))
}

export function threads(rows: CommentRow[], now = Date.now()) {
  const byEntry = new Map<string, Comment[]>()
  for (const { entryId, id, userId, body, createdAt, replyTo, mentionsJson, status, reaction } of rows) {
    const comment: Comment = { id, userId, body, createdAt }
    if (replyTo) comment.replyTo = replyTo
    if (mentionsJson !== '[]') comment.mentions = JSON.parse(mentionsJson)
    if (status && status !== 'answered') comment.commissionerStatus = liveStatus(status, createdAt, now)
    if (userId === null && reaction) comment.commissionerReaction = reaction
    byEntry.set(entryId, [...(byEntry.get(entryId) ?? []), comment])
  }
  for (const list of byEntry.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return byEntry
}
