import type { Entry } from './api'

/** Where a log sits in the feed. The feed's SQL sorts by the same four values, newest first. */
export type FeedPosition = [date: string, occurredAt: number, createdAt: number, id: string]

type Placed = Pick<Entry, 'date' | 'occurredAt' | 'createdAt' | 'id'>

export const feedPosition = (entry: Placed): FeedPosition => [entry.date, entry.occurredAt, entry.createdAt, entry.id]

// The last log of a page rather than a row count, so logs added or deleted in between never repeat or skip one.
export const cursorOf = (entry: Placed) => feedPosition(entry).join('~')

/** Null when the text is not a cursor. */
export function parseCursor(cursor: string): FeedPosition | null {
  const match = /^(\d{4}-\d\d-\d\d)~(\d{1,16})~(\d{1,16})~([\w-]{1,64})$/.exec(cursor)
  return match && [match[1], Number(match[2]), Number(match[3]), match[4]]
}

/** Negative when `a` comes before `b` in the feed. */
export function compareInFeed(a: FeedPosition, b: FeedPosition): number {
  const i = a.findIndex((value, at) => value !== b[at])
  return i < 0 ? 0 : a[i] > b[i] ? -1 : 1
}
