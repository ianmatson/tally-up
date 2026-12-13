import type { Comment } from '../../shared/api'

export type CommentRow = Comment & { entryId: string; botId: string | null; answer: string | null; answeredAt: number; status: Comment['commissionerStatus'] | 'answered' }

export const COMMENTS_SQL = `SELECT c.id, c.entry_id AS entryId, c.user_id AS userId, c.body, c.created_at AS createdAt,
  r.id AS botId, r.status, r.body AS answer, r.created_at AS answeredAt
  FROM comments c JOIN entries e ON e.id=c.entry_id LEFT JOIN commissioner_replies r ON r.comment_id=c.id`

export function threads(rows: CommentRow[], now = Date.now()) {
  const byEntry = new Map<string, Comment[]>()
  for (const { entryId, id, userId, body, createdAt, status, botId, answer, answeredAt } of rows) {
    const list = byEntry.get(entryId) ?? []
    const comment: Comment = { id, userId, body, createdAt }
    if (status && status !== 'answered') {
      comment.commissionerStatus = status === 'pending' && now - createdAt > 30_000 ? 'unavailable' : status
    }
    list.push(comment)
    if (botId && answer) list.push({ id: botId, replyTo: id, userId: null, body: answer, createdAt: answeredAt })
    byEntry.set(entryId, list)
  }
  for (const list of byEntry.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return byEntry
}
