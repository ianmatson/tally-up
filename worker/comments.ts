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

export type CommentRow = Comment & {
  entryId: string
  mentionsJson: string
  botId: string | null
  answer: string | null
  answeredAt: number
  reaction: string | null
  status: Comment['commissionerStatus'] | 'answered'
}

export const COMMENTS_SQL = `SELECT c.id, c.entry_id AS entryId, c.user_id AS userId, c.body, c.created_at AS createdAt,
  (SELECT json_group_array(json_object('userId', user_id, 'start', start_offset, 'end', end_offset))
   FROM (SELECT user_id, start_offset, end_offset FROM comment_mentions WHERE comment_id=c.id ORDER BY start_offset)) AS mentionsJson,
  r.id AS botId, r.status, r.body AS answer, r.created_at AS answeredAt, f.emoji AS reaction
  FROM comments c JOIN entries e ON e.id=c.entry_id LEFT JOIN commissioner_replies r ON r.comment_id=c.id
  LEFT JOIN commissioner_effects f ON f.reply_id=r.id AND f.kind='reaction'`

// Replies to a tag in a log's note. They have no comment above them, so they sit in the thread on their own.
type ReplyStatus = NonNullable<Comment['commissionerStatus']> | 'answered'
export type NoteReplyRow = { id: string; entryId: string; status: ReplyStatus; body: string | null; createdAt: number; reaction: string | null }
export const NOTE_REPLIES_SQL = `SELECT r.id, r.entry_id AS entryId, r.status, r.body, r.created_at AS createdAt, f.emoji AS reaction
  FROM commissioner_replies r JOIN entries e ON e.id=r.entry_id
  LEFT JOIN commissioner_effects f ON f.reply_id=r.id AND f.kind='reaction'`

const STALE_AFTER_MS = 30_000
const liveStatus = (status: Exclude<ReplyStatus, 'answered'>, createdAt: number, now: number) =>
  status === 'pending' && now - createdAt > STALE_AFTER_MS ? 'unavailable' : status

/** Where the Commissioner stands on each note that tagged it and has no reply yet. */
export function noteStatuses(rows: NoteReplyRow[], now = Date.now()) {
  const byEntry = new Map<string, NonNullable<Comment['commissionerStatus']>>()
  for (const { entryId, status, createdAt } of rows) if (status !== 'answered') byEntry.set(entryId, liveStatus(status, createdAt, now))
  return byEntry
}

export function threads(rows: CommentRow[], now = Date.now(), noteReplies: NoteReplyRow[] = []) {
  const byEntry = new Map<string, Comment[]>()
  for (const { entryId, id, status, body, createdAt, reaction } of noteReplies) {
    if (status !== 'answered' || !body) continue
    byEntry.set(entryId, [...(byEntry.get(entryId) ?? []), { id, replyTo: entryId, userId: null, body, createdAt, ...(reaction && { commissionerReaction: reaction }) }])
  }
  for (const { entryId, id, userId, body, createdAt, mentionsJson, status, botId, answer, answeredAt, reaction } of rows) {
    const list = byEntry.get(entryId) ?? []
    const comment: Comment = { id, userId, body, createdAt }
    if (mentionsJson !== '[]') comment.mentions = JSON.parse(mentionsJson)
    if (status && status !== 'answered') {
      comment.commissionerStatus = liveStatus(status, createdAt, now)
    }
    list.push(comment)
    if (botId && answer) list.push({ id: botId, replyTo: id, userId: null, body: answer, createdAt: answeredAt, ...(reaction && { commissionerReaction: reaction }) })
    byEntry.set(entryId, list)
  }
  for (const list of byEntry.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return byEntry
}
