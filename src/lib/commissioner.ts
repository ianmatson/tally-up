import type { Comment, CommissionerBadge, CommissionerBanner, CommissionerPin, Entry, GoalDetail, GroupDetail } from '$shared/api'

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

function statusNote(status: Comment['commissionerStatus'], waiting: boolean, timedOut: boolean): string | null {
  if (status === 'limited') return `${COMMISSIONER_NAME} has reached its reply limit for now. Try again later.`
  if (status === 'unavailable') return `${COMMISSIONER_NAME} couldn't reply this time.`
  if (!waiting) return null
  return timedOut ? `${COMMISSIONER_NAME} is taking a while. Check back later.` : `${COMMISSIONER_NAME} is replying…`
}

export const commissionerNote = (comment: Comment, comments: Comment[], timedOut = false) =>
  statusNote(comment.commissionerStatus, pendingCommentIds(comments).includes(comment.id), timedOut)

type TaggedNote = Pick<Entry, 'id' | 'commissionerStatus' | 'comments'>

/** True while a Commissioner tag in the entry's note has no reply. A reply that already arrived wins over a stale status. */
export const noteReplyPending = (entry: TaggedNote) => entry.commissionerStatus === 'pending' && !entry.comments.some((c) => c.replyTo === entry.id)

/** The same line a tagged comment gets, for a tag in the entry's note. */
export const noteCommissionerNote = (entry: TaggedNote, timedOut = false) => statusNote(entry.commissionerStatus, noteReplyPending(entry), timedOut)

/** Deleting a tagged comment also deletes the reply it got. */
export const withoutComment = (comments: Comment[], commentId: string) =>
  comments.filter((c) => c.id !== commentId && c.replyTo !== commentId)

type Effects = Pick<GroupDetail, 'commissionerEnabled' | 'commissionerBadges' | 'commissionerPin' | 'commissionerBanner'>

const live = (expiresAt: number | null, now: Date) => expiresAt === null || expiresAt > now.getTime()

/** Badges still in force. Nothing shows once the Commissioner is off, even before the server confirms it. */
export const activeBadges = (group: Effects, now: Date): CommissionerBadge[] =>
  group.commissionerEnabled ? (group.commissionerBadges ?? []).filter((badge) => live(badge.expiresAt, now)) : []

/** The badge a member holds, or the Commissioner's own when `userId` is null. */
export const badgeFor = (group: Effects, userId: string | null, now: Date): CommissionerBadge | undefined =>
  activeBadges(group, now).find((badge) => badge.userId === userId)

export function activePin(group: Effects, now: Date): CommissionerPin | null {
  const pin = group.commissionerEnabled ? group.commissionerPin : null
  return pin && live(pin.expiresAt, now) ? pin : null
}

/** The banner the group has up, whether or not this member closed it. */
export const groupBanner = (group: Effects): CommissionerBanner | null => (group.commissionerEnabled ? (group.commissionerBanner ?? null) : null)

/** The banner this member still has to see. */
export function activeBanner(group: Effects): CommissionerBanner | null {
  const banner = groupBanner(group)
  return banner && !banner.dismissed ? banner : null
}

/** Marks a banner closed for this member, unless a newer one has replaced it since. */
export const withBannerDismissed = <G extends Effects>(group: G, bannerId: string): G =>
  group.commissionerBanner?.id === bannerId ? { ...group, commissionerBanner: { ...group.commissionerBanner, dismissed: true } } : group

/** The Commissioner's reactions to a workout, each kept under the id of the reply that made it. */
export const commissionerReactions = (comments: Comment[]): { id: string; emoji: string }[] =>
  comments.flatMap((c) => (isCommissioner(c) && c.commissionerReaction ? [{ id: c.id, emoji: c.commissionerReaction }] : []))

export type ReactionChip = { emoji: string; userIds: string[]; commissionerIds: string[] }

/** Member reactions with the Commissioner's folded in: one chip per emoji, the Commissioner counted once. */
export function reactionChips(entry: Pick<Entry, 'reactions' | 'comments'>, enabled = true): ReactionChip[] {
  const chips: ReactionChip[] = entry.reactions.map((r) => ({ ...r, commissionerIds: [] }))
  for (const { id, emoji } of enabled ? commissionerReactions(entry.comments) : []) {
    let chip = chips.find((c) => c.emoji === emoji)
    if (!chip) chips.push((chip = { emoji, userIds: [], commissionerIds: [] }))
    chip.commissionerIds.push(id)
  }
  return chips
}

/** Admins can remove any effect. Otherwise only the person it lands on: pass the badge holder, pinned comment author or workout owner. */
export const canRemoveEffect = (group: Pick<GroupDetail, 'isAdmin'>, recipientId: string | null, userId: string) =>
  group.isAdmin || recipientId === userId

/** The group as it looks once an effect is gone, so nothing lingers while the refetch is in flight. */
export function withoutEffect<G extends Effects>(group: G, effectId?: string): G {
  if (effectId === undefined) return { ...group, commissionerBadges: [], commissionerPin: null, commissionerBanner: null }
  return {
    ...group,
    commissionerBadges: group.commissionerBadges?.filter((badge) => badge.id !== effectId),
    commissionerPin: group.commissionerPin?.id === effectId ? null : group.commissionerPin,
    commissionerBanner: group.commissionerBanner?.id === effectId ? null : group.commissionerBanner,
  }
}

/** Drops Commissioner reactions from a goal: the one made by reply `effectId`, or all of them. */
export function withoutCommissionerReaction(goal: GoalDetail, effectId?: string): GoalDetail {
  const strip = (c: Comment) => c.commissionerReaction !== undefined && (effectId === undefined || c.id === effectId)
  if (!goal.entries.some((e) => e.comments.some(strip))) return goal
  return {
    ...goal,
    entries: goal.entries.map((e) =>
      e.comments.some(strip) ? { ...e, comments: e.comments.map((c) => (strip(c) ? { ...c, commissionerReaction: undefined } : c)) } : e,
    ),
  }
}

/** Changes whenever the Commissioner replies, reacts or loses a reply, which is when its badges and pin may have changed too. */
export const commissionerSignature = (goal: Pick<GoalDetail, 'entries'> | undefined): string =>
  goal?.entries.flatMap((e) => e.comments.filter(isCommissioner).map((c) => `${c.id}${c.commissionerReaction ?? ''}`)).join() ?? ''

const expiryDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const HOUR_MS = 3_600_000

/** Lower case, to follow a name or a label: "until Dec 16", "5h left". */
export function formatExpiry(expiresAt: number | null, now: Date): string {
  if (expiresAt === null) return 'no end date'
  const left = expiresAt - now.getTime()
  if (left >= 24 * HOUR_MS) return `until ${expiryDate.format(expiresAt)}`
  if (left >= HOUR_MS) return `${Math.floor(left / HOUR_MS)}h left`
  return `${Math.max(1, Math.ceil(left / 60_000))}m left`
}
