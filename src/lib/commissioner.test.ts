import { describe, expect, it } from 'vitest'
import type { Comment, CommissionerBadge, CommissionerPin, GoalDetail } from '$shared/api'
import {
  activeBadges,
  activeBanner,
  activePin,
  badgeFor,
  canRemoveEffect,
  commissionerNote,
  commissionerSignature,
  formatExpiry,
  groupBanner,
  isCommissioner,
  pendingCommentIds,
  reactionChips,
  withBannerDismissed,
  withoutComment,
  withoutCommissionerReaction,
  withoutEffect,
} from './commissioner'

const comment = (id: string, extra: Partial<Comment> = {}): Comment => ({ id, userId: 'a', body: 'hi', createdAt: 0, ...extra })

describe('pendingCommentIds', () => {
  it('lists tagged comments that have no reply yet', () => {
    const comments = [
      comment('1'),
      comment('2', { commissionerStatus: 'pending' }),
      comment('3', { commissionerStatus: 'pending' }),
      comment('4', { userId: null, replyTo: '3' }),
      comment('5', { commissionerStatus: 'limited' }),
    ]
    expect(pendingCommentIds(comments)).toEqual(['2'])
    expect(pendingCommentIds([comment('1')])).toEqual([])
  })
})

describe('commissionerNote', () => {
  it('describes each state and stays quiet for ordinary and answered comments', () => {
    const pending = comment('1', { commissionerStatus: 'pending' })
    const reply = comment('2', { userId: null, replyTo: '1' })
    expect(commissionerNote(pending, [pending])).toBe('Commissioner is replying…')
    expect(commissionerNote(pending, [pending], true)).toMatch(/taking a while/)
    expect(commissionerNote(pending, [pending, reply])).toBeNull()
    expect(commissionerNote(comment('3', { commissionerStatus: 'limited' }), [])).toMatch(/limit/)
    expect(commissionerNote(comment('4', { commissionerStatus: 'unavailable' }), [])).toMatch(/couldn't reply/)
    expect(commissionerNote(comment('5'), [comment('5')])).toBeNull()
    expect(isCommissioner(reply)).toBe(true)
    expect(isCommissioner(pending)).toBe(false)
  })
})

describe('withoutComment', () => {
  it('removes the comment and the reply it got', () => {
    const comments = [comment('1'), comment('2', { userId: null, replyTo: '1' }), comment('3')]
    expect(withoutComment(comments, '1').map((c) => c.id)).toEqual(['3'])
    expect(withoutComment(comments, '2').map((c) => c.id)).toEqual(['1', '3'])
  })
})

const NOW = new Date('2026-12-13T12:00:00Z')
const at = (minutes: number) => NOW.getTime() + minutes * 60_000
const badge = (id: string, userId: string | null, expiresAt: number | null = null): CommissionerBadge => ({
  id, userId, label: 'Early bird', description: 'Logged before sunrise.', emoji: '🌅', color: 'gold', expiresAt,
})
const pin = (expiresAt: number): CommissionerPin => ({
  id: 'p', goalId: 'g', entryId: 'e', commentId: 'c', userId: 'a', body: 'Leg day Friday', expiresAt,
})

describe('badges, pin and banner', () => {
  const group = {
    commissionerEnabled: true,
    commissionerBadges: [badge('1', 'a'), badge('2', 'b', at(-1)), badge('3', null, at(1)), badge('4', 'c', NOW.getTime())],
    commissionerPin: pin(at(1)),
    commissionerBanner: { id: 'n', body: 'Rest day tomorrow', dismissed: false },
  }

  it('drops expired badges and finds the holder, including the Commissioner itself', () => {
    expect(activeBadges(group, NOW).map((b) => b.id)).toEqual(['1', '3'])
    expect(badgeFor(group, 'a', NOW)?.id).toBe('1')
    expect(badgeFor(group, null, NOW)?.id).toBe('3')
    expect(badgeFor(group, 'b', NOW)).toBeUndefined()
    expect(badgeFor(group, null, new Date(at(1)))).toBeUndefined()
  })

  it('shows the pin until it expires', () => {
    expect(activePin(group, NOW)?.id).toBe('p')
    expect(activePin(group, new Date(at(1)))).toBeNull()
    expect(activePin({ commissionerEnabled: true, commissionerPin: null }, NOW)).toBeNull()
    expect(activePin({ commissionerEnabled: true }, NOW)).toBeNull()
  })

  it('shows nothing while the Commissioner is off', () => {
    const off = { ...group, commissionerEnabled: false }
    expect(activeBadges(off, NOW)).toEqual([])
    expect(activePin(off, NOW)).toBeNull()
    expect(activeBadges({}, NOW)).toEqual([])
    expect(groupBanner(off)).toBeNull()
    expect(activeBanner(off)).toBeNull()
  })

  it('shows the banner until this member closes it, and keeps it for the admin after that', () => {
    expect(activeBanner(group)?.id).toBe('n')
    expect(activeBanner({ commissionerEnabled: true })).toBeNull()
    const closed = withBannerDismissed(group, 'n')
    expect(activeBanner(closed)).toBeNull()
    expect(groupBanner(closed)?.id).toBe('n')
    expect(closed.commissionerBadges).toBe(group.commissionerBadges)
  })

  it('leaves a newer banner up when an older one is closed', () => {
    expect(withBannerDismissed(group, 'old')).toBe(group)
    expect(withBannerDismissed({ commissionerEnabled: true, commissionerBanner: null }, 'n').commissionerBanner).toBeNull()
  })

  it('forgets one effect by id, or all of them', () => {
    expect(withoutEffect(group, '1').commissionerBadges?.map((b) => b.id)).toEqual(['2', '3', '4'])
    expect(withoutEffect(group, '1').commissionerPin?.id).toBe('p')
    expect(withoutEffect(group, 'p').commissionerPin).toBeNull()
    expect(withoutEffect(group, 'p').commissionerBadges).toHaveLength(4)
    expect(withoutEffect(group, 'p').commissionerBanner?.id).toBe('n')
    expect(withoutEffect(group, 'n').commissionerBanner).toBeNull()
    expect(withoutEffect(group, 'n').commissionerPin?.id).toBe('p')
    expect(withoutEffect(group)).toMatchObject({ commissionerBadges: [], commissionerPin: null, commissionerBanner: null, commissionerEnabled: true })
  })

  it('lets admins and the recipient remove an effect', () => {
    expect(canRemoveEffect({ isAdmin: true }, 'a', 'z')).toBe(true)
    expect(canRemoveEffect({ isAdmin: true }, null, 'z')).toBe(true)
    expect(canRemoveEffect({ isAdmin: false }, 'a', 'a')).toBe(true)
    expect(canRemoveEffect({ isAdmin: false }, 'a', 'b')).toBe(false)
    expect(canRemoveEffect({ isAdmin: false }, null, 'b')).toBe(false)
  })

  it('says how long an effect lasts', () => {
    expect(formatExpiry(null, NOW)).toBe('no end date')
    expect(formatExpiry(at(30), NOW)).toBe('30m left')
    expect(formatExpiry(at(0.2), NOW)).toBe('1m left')
    expect(formatExpiry(at(5 * 60 + 59), NOW)).toBe('5h left')
    expect(formatExpiry(at(3 * 24 * 60), NOW)).toMatch(/^until .*16/)
  })
})

describe('Commissioner reactions', () => {
  const comments = [
    comment('1', { commissionerStatus: 'pending' }),
    comment('2', { userId: null, replyTo: '1', commissionerReaction: '🔥' }),
    comment('3', { userId: null, replyTo: '1' }),
    comment('4', { userId: null, replyTo: '1', commissionerReaction: '🫡' }),
    comment('5', { userId: null, replyTo: '1', commissionerReaction: '🔥' }),
    // Only the Commissioner's own replies can carry one.
    comment('6', { commissionerReaction: '💀' }),
  ]
  const entry = { reactions: [{ emoji: '👍', userIds: ['a'] }, { emoji: '🔥', userIds: ['a', 'b'] }], comments }

  it('folds them into the member reactions, one chip per emoji', () => {
    expect(reactionChips(entry)).toEqual([
      { emoji: '👍', userIds: ['a'], commissionerIds: [] },
      { emoji: '🔥', userIds: ['a', 'b'], commissionerIds: ['2', '5'] },
      { emoji: '🫡', userIds: [], commissionerIds: ['4'] },
    ])
    expect(entry.reactions[1]).toEqual({ emoji: '🔥', userIds: ['a', 'b'] })
  })

  it('leaves them out while the Commissioner is off', () => {
    expect(reactionChips(entry, false).map((c) => [c.emoji, c.commissionerIds])).toEqual([['👍', []], ['🔥', []]])
  })

  it('removes one by reply id, or all, without touching other goals', () => {
    const goal = { id: 'g', entries: [{ id: 'e', comments }, { id: 'f', comments: [comment('9')] }] } as unknown as GoalDetail
    const reactionsIn = (g: GoalDetail) => g.entries[0].comments.map((c) => c.commissionerReaction)
    const one = withoutCommissionerReaction(goal, '2')
    expect(reactionsIn(one)).toEqual([undefined, undefined, undefined, '🫡', '🔥', '💀'])
    expect(one.entries[1]).toBe(goal.entries[1])
    expect(reactionsIn(withoutCommissionerReaction(goal)).filter(Boolean)).toEqual([])
    expect(withoutCommissionerReaction(goal, 'nope')).toBe(goal)
    expect(reactionsIn(goal)[1]).toBe('🔥')
  })

  it('has a signature that moves when a reply arrives, reacts or goes', () => {
    const goal = (list: Comment[]) => ({ entries: [{ comments: list }] }) as unknown as GoalDetail
    const base = commissionerSignature(goal(comments))
    expect(commissionerSignature(goal([...comments]))).toBe(base)
    expect(commissionerSignature(goal([...comments, comment('7')]))).toBe(base)
    expect(commissionerSignature(goal([...comments, comment('7', { userId: null })]))).not.toBe(base)
    expect(commissionerSignature(goal(comments.filter((c) => c.id !== '3')))).not.toBe(base)
    expect(commissionerSignature(goal(comments.map((c) => (c.id === '2' ? { ...c, commissionerReaction: undefined } : c))))).not.toBe(base)
    expect(commissionerSignature(undefined)).toBe('')
  })
})
