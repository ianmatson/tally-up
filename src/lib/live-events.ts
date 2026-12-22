import type { LiveEvent } from '$shared/live'

export type LiveChanges = {
  /** Reload everything. Nothing else is listed then. */
  all: boolean
  group: boolean
  /** Goals whose scores changed. */
  goals: string[]
  entries: { goalId: string; entryId: string; added: boolean }[]
}

/** Adds up a burst of events, so ten changes to one log load it once. */
export function mergeEvents(events: LiveEvent[]): LiveChanges {
  if (events.some((event) => event.type === 'all')) return { all: true, group: false, goals: [], entries: [] }
  const goals = new Set<string>()
  const entries = new Map<string, LiveChanges['entries'][number]>()
  for (const event of events) {
    if (event.type !== 'entry' && event.type !== 'thread') continue
    const scored = event.type === 'entry'
    if (scored) goals.add(event.goalId)
    entries.set(event.entryId, { goalId: event.goalId, entryId: event.entryId, added: scored || !!entries.get(event.entryId)?.added })
  }
  // A log can earn a title, which the group carries.
  return { all: false, group: goals.size > 0 || events.some((event) => event.type === 'group'), goals: [...goals], entries: [...entries.values()] }
}
