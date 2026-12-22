import { compareInFeed, feedPosition, parseCursor } from '$shared/feed-order'
import type { Entry, EntryPage } from '$shared/api'

/**
 * Puts the current copy of a log where it belongs in the loaded pages, or takes it out when it is null. A log older than
 * everything loaded is left out: it comes with its own page. The pages' cursors stay as they are, so the next page still fits.
 */
export function placeEntry<T extends { pages: EntryPage[] }>(feed: T, entryId: string, entry: Entry | null): T {
  const pages = feed.pages.map((page) => ({ ...page, entries: page.entries.filter((e) => e.id !== entryId) }))
  if (entry) {
    const position = feedPosition(entry)
    const page = pages.find(({ next }) => {
      const end = next && parseCursor(next)
      return !end || compareInFeed(position, end) <= 0
    })
    if (page) {
      const at = page.entries.findIndex((e) => compareInFeed(position, feedPosition(e)) < 0)
      page.entries.splice(at < 0 ? page.entries.length : at, 0, entry)
    }
  }
  return { ...feed, pages }
}
