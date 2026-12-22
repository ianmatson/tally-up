/**
 * What a group's open apps are told when something changes. It only says where to look: every app loads the change
 * itself, through the same endpoints and access checks as always.
 */
export type LiveEvent =
  /** A log was added, edited or deleted, so scores changed too. */
  | { type: 'entry'; goalId: string; entryId: string }
  /** A log's comments or reactions changed. */
  | { type: 'thread'; goalId: string; entryId: string }
  /** The group itself changed: its name, members or what the Commissioner handed out. */
  | { type: 'group' }
  /** Too much changed to list, like a goal's activities or a member leaving with their logs. */
  | { type: 'all' }
  /** Sent only to someone who is no longer in the group, just before they are disconnected. */
  | { type: 'removed' }

/** Sent with every write, so the app that made a change is not told about it. */
export const LIVE_CLIENT_HEADER = 'x-live-client'

/** The server answers a ping without waking the group's object up. */
export const LIVE_PING = 'ping'
export const LIVE_PONG = 'pong'
