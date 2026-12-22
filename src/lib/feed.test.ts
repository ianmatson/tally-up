import { describe, expect, it } from 'vitest'
import type { Entry } from '$shared/api'
import { cursorOf } from '$shared/feed-order'
import { placeEntry } from './feed'
import { mergeEvents } from './live-events'

const entry = (id: string, day: number, note = '') => ({ id, date: `2026-12-${String(day).padStart(2, '0')}`, occurredAt: day, createdAt: day, note }) as Entry
const feed = (more = true) => ({
  pages: [
    { entries: [entry('a', 20), entry('b', 18)], next: cursorOf(entry('b', 18)) },
    { entries: [entry('c', 16), entry('d', 14)], next: more ? cursorOf(entry('d', 14)) : null },
  ],
})
const place = (id: string, value: Entry | null, more = true) => placeEntry(feed(more), id, value).pages.map((page) => page.entries.map((e) => e.id).join(''))

describe('putting a changed log in the feed', () => {
  it('adds a new one in order, on the page that covers it', () => {
    expect(place('x', entry('x', 21))).toEqual(['xab', 'cd'])
    expect(place('x', entry('x', 19))).toEqual(['axb', 'cd'])
    expect(place('x', entry('x', 17))).toEqual(['ab', 'xcd'])
  })

  it('leaves out one older than what is loaded, unless nothing older is left to load', () => {
    expect(place('x', entry('x', 1))).toEqual(['ab', 'cd'])
    expect(place('x', entry('x', 1), false)).toEqual(['ab', 'cdx'])
  })

  it('replaces, moves and removes one that is there', () => {
    expect(placeEntry(feed(), 'b', entry('b', 18, 'edited')).pages[0].entries[1].note).toBe('edited')
    expect(place('a', entry('a', 15))).toEqual(['b', 'cad'])
    expect(place('c', null)).toEqual(['ab', 'd'])
  })

  it('keeps the cursors, so the next page neither repeats nor skips a log', () => {
    expect(placeEntry(feed(), 'd', null).pages[1].next).toBe(cursorOf(entry('d', 14)))
  })
})

describe('adding up live events', () => {
  const at = { goalId: 'g', entryId: 'e' }
  it('loads a log once, and scores only when it changed them', () => {
    expect(mergeEvents([{ type: 'thread', ...at }, { type: 'thread', ...at }])).toEqual({ all: false, group: false, goals: [], entries: [{ ...at, added: false }] })
    expect(mergeEvents([{ type: 'entry', ...at }, { type: 'thread', ...at }])).toEqual({ all: false, group: true, goals: ['g'], entries: [{ ...at, added: true }] })
  })
  it('reloads everything at most once', () => {
    expect(mergeEvents([{ type: 'entry', ...at }, { type: 'all' }, { type: 'group' }])).toEqual({ all: true, group: false, goals: [], entries: [] })
  })
})
