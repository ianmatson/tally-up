import type { CommissionerBadge, CommissionerPin } from '../../shared/api'
import { normalizeReaction } from '../../shared/social'
import { hasProfanity } from './prompt'

// An effect is owned by its source reply. Keep internal IDs out of model inputs.
export const GROUP_EFFECTS_SQL = `SELECT f.reply_id AS id, f.kind, f.user_id AS userId,
    f.label,f.description,f.emoji,f.color,f.expires_at AS expiresAt, c.id AS commentId,c.body,c.entry_id AS entryId,e.goal_id AS goalId
  FROM commissioner_effects f LEFT JOIN comments c ON c.id=f.comment_id LEFT JOIN entries e ON e.id=c.entry_id
  WHERE f.group_id=? AND f.kind IN ('badge','pin') AND (f.expires_at IS NULL OR f.expires_at>?)`

type Row = ({ kind: 'badge' } & CommissionerBadge) | ({ kind: 'pin' } & CommissionerPin)
export function groupEffects(rows: unknown[]) {
  const commissionerBadges: CommissionerBadge[] = []
  let commissionerPin: CommissionerPin | null = null
  for (const row of rows as Row[]) {
    if (row.kind === 'badge') {
      const { id, userId, label, description, emoji, color, expiresAt } = row
      commissionerBadges.push({ id, userId, label, description, emoji, color, expiresAt })
    } else {
      const { id, goalId, entryId, commentId, userId, body, expiresAt } = row
      commissionerPin = { id, goalId, entryId, commentId, userId, body, expiresAt }
    }
  }
  return { commissionerBadges, commissionerPin }
}

const colors = ['gold', 'blue', 'green', 'purple', 'red'] as const
const emoji = { type: 'string', description: 'One emoji.' }
const member = { type: 'string', description: 'Member key such as m2, or self for the Commissioner.' }
/** Badge labels sit beside names, so they have to stay short. */
const BADGE_LABEL_MAX = 20
const hours = { type: 'integer', minimum: 1, maximum: 168 }
function tool(name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) {
  return { name, description, type: 'function', strict: false,
    parameters: { type: 'object', properties, required, additionalProperties: false } }
}
export const photoTool = tool('view_photo', 'Look at the photo on the tagged workout. Only this entry, once.')
export const effectTools = [
  tool('post_banner', 'Show one short message at the top of the group until each member dismisses it. Replaces the current banner for everyone.',
    { message: { type: 'string', maxLength: 160, description: 'Standalone plain text. No links or tags.' } }, ['message']),
  tool('award_badge', `Give or replace one group badge. Clean custom label, ${BADGE_LABEL_MAX} characters max. Omit hours for no expiration.`,
    { member, label: { type: 'string', maxLength: BADGE_LABEL_MAX, description: `At most ${BADGE_LABEL_MAX} characters, counting spaces.` },
      description: { type: 'string', maxLength: 140, description: 'One line shown when someone taps the badge. Say what it is for, in your voice, so it lands without the thread.' },
      emoji, color: { type: 'string', enum: colors }, hours },
    ['member', 'label', 'description', 'emoji', 'color']),
  tool('remove_badge', 'Take back the current badge from this member or yourself.', { member }, ['member']),
  tool('react', 'React to this workout with one emoji as the Commissioner. Replaces your prior reaction.', { emoji }, ['emoji']),
  tool('pin_comment', 'Pin a human comment from this thread for the group. Defaults to the tag and 24 hours.',
    { comment: { type: 'string', description: 'Comment key (c1 etc.) from this thread. Omit for the tag.' }, hours }),
  tool('unpin_comment', 'Remove the current group pin without deleting the comment.'),
]

export type Effect =
  | { kind: 'banner'; body: string }
  | { kind: 'badge'; userId: string | null; label: string; description: string; color: CommissionerBadge['color']; emoji: string; hours?: number }
  | { kind: 'pin'; userId: string; commentId: string; hours: number }
  | { kind: 'reaction'; userId: string; entryId: string; emoji: string }
  | { kind: 'remove'; id: string }

const singleEmoji = new RegExp('^\\p{RGI_Emoji}$', 'v')
export function effectFor(
  name: string, fields: unknown, state: ReturnType<typeof groupEffects>,
  members: Map<string, string>, comments: Map<string, { id: string; userId: string }>,
  entry: { id: string; userId: string },
): Effect | string {
  const tool = effectTools.find(t => t.name === name)
  if (!tool || !fields || typeof fields !== 'object' || Array.isArray(fields) ||
      Object.keys(fields).some(k => !Object.hasOwn(tool.parameters.properties, k))) return 'Invalid arguments'
  const { member, label, description, color, hours, emoji, message, comment = 'tag' } = fields as Record<string, unknown>
  if (name === 'post_banner') {
    if (typeof message !== 'string' || !message.trim() || message.length > 160 || hasProfanity(message) ||
        /[\p{Cc}\p{Bidi_Control}@<>]|\b[mcge]\d+\b|https?:|www\./iu.test(message))
      return 'Use one clean line of 1–160 characters without links or tags.'
    return { kind: 'banner', body: message.trim() }
  }
  if (hours !== undefined && (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 168))
    return 'Omit hours or use a whole number from 1 to 168.'
  if (name === 'unpin_comment') return state.commissionerPin ? { kind: 'remove', id: state.commissionerPin.id } : 'Nothing is pinned.'
  if (name === 'pin_comment') {
    if (state.commissionerPin) return 'There is already a group pin.'
    const target = typeof comment === 'string' && comments.get(comment)
    return target ? { kind: 'pin', userId: target.userId, commentId: target.id, hours: hours ?? 24 } : 'Use a comment key from this thread.'
  }
  const userId = member === 'self' ? null : typeof member === 'string' ? members.get(member) : undefined
  if (name === 'remove_badge') {
    const badge = state.commissionerBadges.find(b => b.userId === userId)
    return badge ? { kind: 'remove', id: badge.id } : 'No badge for that member.'
  }
  if (typeof emoji !== 'string' || emoji.length > 32 || !singleEmoji.test(emoji)) return 'Use a single emoji.'
  if (name === 'react') return { kind: 'reaction', userId: entry.userId, entryId: entry.id, emoji: normalizeReaction(emoji) }
  if (userId === undefined) return 'Use a roster key or self.'
  const shade = colors.find(c => c === color)
  if (!shade || typeof label !== 'string' || !label.trim() || label.trim().length > BADGE_LABEL_MAX || hasProfanity(label) ||
      /[\p{C}@]|\b[mcge]\d+\b|https?:/iu.test(label)) return `Use a palette color and a clean plain label of 1–${BADGE_LABEL_MAX} characters.`
  if (typeof description !== 'string' || !description.trim() || description.length > 140 || hasProfanity(description) ||
      /[\p{C}@<>]|\b[mcge]\d+\b|https?:|www\./iu.test(description)) return 'Add a clean one-line description of 1–140 characters without links or tags.'
  return { kind: 'badge', userId, label: label.trim(), description: description.trim(), color: shade, emoji, hours }
}

// Run only in the publication batch. A stale session, deleted tag or failed
// generation must never grant an effect. Removal targets the exact version seen.
export function effectStatements(db: D1Database, effect: Effect, id: string, groupId: string, now: number) {
  const published = `SELECT 1 FROM commissioner_replies WHERE id=? AND group_id=? AND status='answered' AND created_at=?`
  if (effect.kind === 'banner') {
    return [db.prepare(`INSERT OR REPLACE INTO commissioner_banners (group_id,reply_id,body)
      SELECT ?,?,? WHERE EXISTS (${published})`).bind(groupId, id, effect.body, id, groupId, now)]
  }
  if (effect.kind === 'remove') {
    return [db.prepare(`DELETE FROM commissioner_effects WHERE group_id=? AND reply_id=? AND EXISTS (${published})`)
      .bind(groupId, effect.id, id, groupId, now)]
  }
  const badge = effect.kind === 'badge' ? effect : null
  const expiresAt = effect.kind !== 'reaction' && effect.hours ? now + effect.hours * 3600000 : null
  // Unlike badges and reactions, a new pin can't replace a live one. If two
  // tags race, the unique index rolls back the second reply with its action.
  const insert = effect.kind === 'pin' ? 'INSERT' : 'INSERT OR REPLACE'
  const write = db.prepare(`${insert} INTO commissioner_effects
    (reply_id,group_id,kind,user_id,entry_id,comment_id,label,description,color,emoji,expires_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (${published})`)
    .bind(id, groupId, effect.kind, effect.userId, effect.kind === 'reaction' ? effect.entryId : null,
      effect.kind === 'pin' ? effect.commentId : null, badge?.label ?? null, badge?.description ?? null, badge?.color ?? null,
      effect.kind === 'pin' ? null : effect.emoji, expiresAt, id, groupId, now)
  if (effect.kind !== 'pin') return [write]
  return [
    db.prepare("DELETE FROM commissioner_effects WHERE group_id=? AND kind='pin' AND expires_at<=?").bind(groupId, now),
    write,
  ]
}
