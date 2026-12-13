import type { Comment } from '$shared/api'

export const COMMISSIONER_NAME = 'Commissioner'
export const COMMISSIONER_TAG = '@Commissioner'

export const POLL_INTERVAL_MS = 2500
export const POLL_TIMEOUT_MS = 60_000

export const isCommissioner = (comment: Comment) => comment.userId === null

/** Tagged comments still waiting for a reply. A reply that already arrived wins over a stale status. */
export function pendingCommentIds(comments: Comment[]): string[] {
  const answered = new Set(comments.map((c) => c.replyTo))
  return comments.filter((c) => c.commissionerStatus === 'pending' && !answered.has(c.id)).map((c) => c.id)
}

export function commissionerNote(comment: Comment, comments: Comment[], timedOut = false): string | null {
  if (comment.commissionerStatus === 'limited') return `${COMMISSIONER_NAME} has reached its reply limit for now. Try again later.`
  if (comment.commissionerStatus === 'unavailable') return `${COMMISSIONER_NAME} couldn't reply this time.`
  if (!pendingCommentIds(comments).includes(comment.id)) return null
  return timedOut ? `${COMMISSIONER_NAME} is taking a while. Check back later.` : `${COMMISSIONER_NAME} is replying…`
}

/** Deleting a tagged comment also deletes the reply it got. */
export const withoutComment = (comments: Comment[], commentId: string) =>
  comments.filter((c) => c.id !== commentId && c.replyTo !== commentId)
