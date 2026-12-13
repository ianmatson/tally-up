import { describe, expect, it } from 'vitest'
import type { Comment } from '$shared/api'
import { mentionsCommissioner } from '$shared/social'
import { commissionerNote, isCommissioner, pendingCommentIds, withoutComment } from './commissioner'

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
