import { describe, expect, it } from 'vitest'
import { memberHandles, memberMentions, mentionsCommissioner } from '$shared/social'
import { activeMention, completeMention, mentionOptions, mentionSegments, startMention } from './mentions'

const members = [
  { id: 'a', name: 'Alice Park', avatarUrl: null },
  { id: 'b', name: 'Bob Stone', avatarUrl: 'bob.png' },
  { id: 'c', name: 'Alex Wong', avatarUrl: null },
  { id: 'd', name: 'Alex Reyes', avatarUrl: null },
  { id: 'e', name: 'José Díaz', avatarUrl: null },
]
const handles = memberHandles(members)
const names = (query: string, options?: Parameters<typeof mentionOptions>[3]) => mentionOptions(members, handles, query, options).map((o) => o.name)

describe('activeMention', () => {
  it('finds the tag being typed at the caret', () => {
    expect(activeMention('@', 1)).toEqual({ start: 0, query: '' })
    expect(activeMention('nice @al', 8)).toEqual({ start: 5, query: 'al' })
    expect(activeMention('nice\n(@al', 9)).toEqual({ start: 6, query: 'al' })
    expect(activeMention('@alice and @bo', 14)).toEqual({ start: 11, query: 'bo' })
    expect(activeMention('@alice rest', 3)).toEqual({ start: 0, query: 'al' })
  })

  it('ignores an @ that cannot start a tag and tags the caret has left', () => {
    expect(activeMention('mail a@b', 8)).toBeNull()
    expect(activeMention('@@al', 4)).toBeNull()
    expect(activeMention('@alice ', 7)).toBeNull()
    expect(activeMention('@alice,', 7)).toBeNull()
    expect(activeMention('hello', 5)).toBeNull()
    expect(activeMention('', 9)).toBeNull()
  })
})

describe('mentionOptions', () => {
  it('lists everyone but you for a bare @', () => {
    expect(names('', { exclude: 'a' })).toEqual(['Alex Reyes', 'Alex Wong', 'Bob Stone', 'José Díaz'])
  })

  it('matches handles and names without minding case or accents, handles first', () => {
    expect(names('AL')).toEqual(['Alex Reyes', 'Alex Wong', 'Alice Park'])
    expect(names('wo')).toEqual(['Alex Wong'])
    expect(names('alexw')).toEqual(['Alex Wong'])
    expect(names('jose')).toEqual(['José Díaz'])
    expect(names('s')).toEqual(['Bob Stone'])
    expect(names('zz')).toEqual([])
  })

  it('offers the handle the server resolves', () => {
    const [bob] = mentionOptions(members, handles, 'bob')
    expect(bob).toEqual({ handle: handles.get('b'), name: 'Bob Stone', avatarUrl: 'bob.png', ai: false })
  })

  it('offers the Commissioner first, only where it is on', () => {
    expect(names('', { commissioner: true })[0]).toBe('Commissioner')
    expect(names('comm', { commissioner: true })).toEqual(['Commissioner'])
    expect(names('commish', { commissioner: true })).toEqual(['Commissioner'])
    expect(names('comm')).toEqual([])
    expect(names('bo', { commissioner: true })).toEqual(['Bob Stone'])
  })
})

describe('completeMention', () => {
  it('replaces the typed tag with the handle and a space', () => {
    expect(completeMention('@al', 0, 3, '@Alice', 500)).toEqual({ text: '@Alice ', caret: 7 })
    expect(completeMention('go (@bo', 4, 7, '@Bob', 500)).toEqual({ text: 'go (@Bob ', caret: 9 })
    expect(completeMention('@al rest', 0, 3, '@Alice', 500)).toEqual({ text: '@Alice rest', caret: 6 })
  })

  it('swallows the rest of a tag the caret sits inside, but not punctuation', () => {
    expect(completeMention('@alxx, hi', 0, 3, '@Alice', 500)).toEqual({ text: '@Alice, hi', caret: 6 })
    expect(completeMention('@alnext', 0, 3, '@Alice', 500)?.text).toBe('@Alice ')
    expect(completeMention('@@bob', 0, 1, '@Alice', 500)?.text).toBe('@Alice @bob')
  })

  it('writes tags the server resolves, several per comment', () => {
    const first = completeMention('@bo', 0, 3, handles.get('b')!, 500)!
    const draft = first.text + 'and @'
    const second = completeMention(draft, draft.length - 1, draft.length, handles.get('c')!, 500)!
    expect(memberMentions(second.text.trim(), members).map((m) => m.userId)).toEqual(['b', 'c'])
    expect(mentionsCommissioner(completeMention('@comm', 0, 5, '@Commissioner', 500)!.text)).toBe(true)
  })

  it('refuses when the comment would get too long', () => {
    expect(completeMention('x'.repeat(496) + ' @a', 497, 499, '@Alice', 500)).toBeNull()
  })
})

describe('startMention', () => {
  it('adds an @ that starts a tag wherever the caret is', () => {
    expect(startMention('', 0, 0, 500)).toEqual({ text: '@', caret: 1 })
    expect(startMention('nice', 4, 4, 500)).toEqual({ text: 'nice @', caret: 6 })
    expect(startMention('nice ', 5, 5, 500)).toEqual({ text: 'nice @', caret: 6 })
    expect(startMention('who won?', 0, 3, 500)).toEqual({ text: '@ won?', caret: 1 })
    for (const draft of ['', 'nice', 'nice ', 'a\n', '@Bob']) {
      const edit = startMention(draft, draft.length, draft.length, 500)!
      expect(activeMention(edit.text, edit.caret)?.query).toBe('')
    }
  })

  it('refuses when the comment would get too long', () => {
    expect(startMention('x'.repeat(499), 499, 499, 500)).toBeNull()
  })
})

describe('mentionSegments', () => {
  it('splits a comment around its tags', () => {
    expect(mentionSegments('hey @Bob and @Alice!', [{ userId: 'b', start: 4, end: 8 }, { userId: 'a', start: 13, end: 19 }])).toEqual([
      { text: 'hey ' },
      { text: '@Bob', userId: 'b' },
      { text: ' and ' },
      { text: '@Alice', userId: 'a' },
      { text: '!' },
    ])
    expect(mentionSegments('@Bob', [{ userId: 'b', start: 0, end: 4 }])).toEqual([{ text: '@Bob', userId: 'b' }])
  })

  it('renders what the server resolved', () => {
    const body = 'nice one @bob, @nobody and @Commissioner'
    const segments = mentionSegments(body, memberMentions(body, members))
    expect(segments.filter((s) => s.userId)).toEqual([{ text: '@bob', userId: 'b' }])
    expect(segments.map((s) => s.text).join('')).toBe(body)
  })

  it('keeps the whole body as text when there are no tags or the spans do not fit it', () => {
    expect(mentionSegments('plain')).toEqual([{ text: 'plain' }])
    expect(mentionSegments('')).toEqual([])
    const broken = [{ userId: 'a', start: 2, end: 5 }, { userId: 'b', start: 4, end: 6 }, { userId: 'c', start: 6, end: 99 }]
    expect(mentionSegments('0123456789', broken)).toEqual([{ text: '01' }, { text: '234', userId: 'a' }, { text: '56789' }])
  })
})
