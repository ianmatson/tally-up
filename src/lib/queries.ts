import { type InfiniteData, infiniteQueryOptions, MutationCache, QueryCache, QueryClient, queryOptions } from '@tanstack/svelte-query'
import { toast } from 'svelte-sonner'
import type { Entry, EntryPage, GoalDetail, GoalOutcome, GoalResponse, GroupDetail, GroupSummary, InvitePreview, NotificationConfig, User } from '$shared/api'
import { api, ApiError } from './api'
import { placeEntry } from './feed'
import { unpackTotals } from './goal-totals'

const MAX_RETRIES = 2

function signOutOnExpiredSession(error: Error) {
  if (error instanceof ApiError && error.status === 401) queryClient.setQueryData(meQuery().queryKey, null)
}

/** Marks mutations that change a log on screen themselves, so a live update never loads over one. */
export const ENTRY_EDIT_KEY = ['entry-edit'] as const
let entryEdits = 0

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: signOutOnExpiredSession }),
  mutationCache: new MutationCache({
    onMutate: (_variables, mutation) => {
      if (mutation.options.mutationKey?.[0] === ENTRY_EDIT_KEY[0]) entryEdits++
    },
    onError: (error, _variables, _context, mutation) => {
      signOutOnExpiredSession(error)
      if (!mutation.meta?.inlineError) toast.error(error.message)
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < MAX_RETRIES,
    },
  },
})

export const meQuery = () =>
  queryOptions({
    queryKey: ['me'],
    queryFn: () => api<{ user: User | null }>('/me').then((r) => r.user),
    staleTime: Infinity,
  })

export const groupsQuery = () => queryOptions({ queryKey: ['groups'], queryFn: () => api<GroupSummary[]>('/groups') })

export const groupQuery = (groupId: string) =>
  queryOptions({ queryKey: ['group', groupId], queryFn: () => api<GroupDetail>(`/groups/${groupId}`) })

// Under the group's key, so anything that refreshes the group refreshes its history too.
export const outcomesQuery = (groupId: string) =>
  queryOptions({ queryKey: ['group', groupId, 'outcomes'], queryFn: () => api<GoalOutcome[]>(`/groups/${groupId}/outcomes`) })

export const allGoalsKey = ['goal'] as const

export const goalQuery = (goalId: string) =>
  queryOptions({
    queryKey: ['goal', goalId],
    queryFn: async (): Promise<GoalDetail> => {
      const goal = await api<GoalResponse>(`/goals/${goalId}/totals`)
      return { ...goal, totals: unpackTotals(goal.startDate, goal.totals) }
    },
  })

// The feed and single logs sit under the goal's key, so anything that refreshes the goal refreshes them too.
const feedKey = (goalId: string) => ['goal', goalId, 'feed']
export type Feed = InfiniteData<EntryPage, string | null>

const loadedEntries = (goalId: string, memberId: string | null = null): Entry[] =>
  queryClient.getQueryData<Feed>([...feedKey(goalId), memberId])?.pages.flatMap((page) => page.entries) ?? []

/** A goal's logs, newest first, a page at a time: everyone's, or one member's. */
export const feedQuery = (goalId: string, memberId: string | null = null) =>
  infiniteQueryOptions({
    queryKey: [...feedKey(goalId), memberId],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ ...(memberId && { member: memberId }), ...(pageParam && { before: pageParam }) })
      return api<EntryPage>(`/goals/${goalId}/entries?${params}`)
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page: EntryPage) => page.next,
    // Shows a member's logs that everyone's feed already has while the rest load.
    placeholderData: (): Feed | undefined => {
      const entries = memberId ? loadedEntries(goalId).filter((entry) => entry.userId === memberId) : []
      return entries.length ? { pages: [{ entries, next: null }], pageParams: [null] } : undefined
    },
  })

/** Keeps only the newest page of a feed someone has left. A refresh reloads every page it has, one after another. */
export function rewindFeed(goalId: string, memberId: string | null) {
  const { queryKey } = feedQuery(goalId, memberId)
  const state = queryClient.getQueryState(queryKey)
  if (!state?.data || state.data.pages.length < 2) return
  const { pages, pageParams } = state.data
  // A feed that was due for a refresh still is.
  queryClient.setQueryData(queryKey, { pages: pages.slice(0, 1), pageParams: pageParams.slice(0, 1) }, { updatedAt: state.isInvalidated ? 0 : state.dataUpdatedAt })
}

function patchFeeds(goalId: string, change: (entry: Entry) => Entry) {
  queryClient.setQueriesData<Feed>(
    { queryKey: feedKey(goalId) },
    (feed) => feed && { ...feed, pages: feed.pages.map((page) => ({ ...page, entries: page.entries.map(change) })) },
  )
}

/** One log, loaded fresh for its thread. The feeds take the same copy, so they never show less than the thread did. */
export const entryQuery = (goalId: string, entryId: string) =>
  queryOptions({
    queryKey: ['goal', goalId, 'entry', entryId],
    queryFn: async () => {
      const fresh = await api<Entry>(`/goals/${goalId}/entries/${entryId}`)
      patchFeeds(goalId, (entry) => (entry.id === entryId ? fresh : entry))
      return fresh
    },
  })

/** Changes a goal's logs wherever they are loaded: the feeds and any open thread. */
export function patchEntries(goalId: string, change: (entry: Entry) => Entry) {
  patchFeeds(goalId, change)
  queryClient.setQueriesData<Entry>({ queryKey: ['goal', goalId, 'entry'] }, (entry) => entry && change(entry))
}

export const patchEntry = (goalId: string, entryId: string, change: (entry: Entry) => Entry) =>
  patchEntries(goalId, (entry) => (entry.id === entryId ? change(entry) : entry))

/** A log that is already on screen somewhere, so opening it need not wait. */
export const loadedEntry = (goalId: string, entryId: string): Entry | undefined => loadedEntries(goalId).find((entry) => entry.id === entryId)

const editingEntries = () => queryClient.isMutating({ mutationKey: ENTRY_EDIT_KEY }) > 0

const entryEditsSettled = () =>
  new Promise<void>((resolve) => {
    if (!editingEntries()) return resolve()
    const stop = queryClient.getMutationCache().subscribe(() => {
      if (editingEntries()) return
      stop()
      resolve()
    })
  })

const cachedFeeds = (goalId: string) => queryClient.getQueryCache().findAll({ queryKey: feedKey(goalId) })

/**
 * Loads one log that someone else changed and puts it where it belongs in every feed. Reloading the feeds instead would
 * fetch each page again.
 */
export async function syncEntry(goalId: string, entryId: string, added: boolean) {
  const { queryKey } = entryQuery(goalId, entryId)
  const feeds = cachedFeeds(goalId).filter((query) => query.state.data || query.state.fetchStatus !== 'idle')
  const shown = !!queryClient.getQueryData(queryKey)
  // A comment on a log that has not been scrolled to yet comes with its page.
  if (!shown && !(added && feeds.length) && !feeds.some((query) => query.state.fetchStatus !== 'idle') && !loadedInFeeds(goalId, entryId)) return
  let fresh: Entry | null
  let editsBefore: number
  do {
    await entryEditsSettled()
    editsBefore = entryEdits
    fresh = await api<Entry>(`/goals/${goalId}/entries/${entryId}`).catch((error) => {
      if (error instanceof ApiError && error.status === 404) return null
      throw error
    })
    // A page requested before the change would bring the old copy back.
    await Promise.allSettled(cachedFeeds(goalId).map((query) => query.state.fetchStatus === 'fetching' && query.promise))
  } while (editsBefore !== entryEdits || editingEntries())
  for (const { queryKey: key } of cachedFeeds(goalId)) {
    const memberId = key.at(-1) as string | null
    queryClient.setQueryData<Feed>(key, (feed) => feed && placeEntry(feed, entryId, fresh && (!memberId || fresh.userId === memberId) ? fresh : null))
  }
  if (fresh && queryClient.getQueryData(queryKey)) queryClient.setQueryData(queryKey, fresh)
  // Loads again to find out it is gone, which closes its thread.
  if (!fresh) queryClient.invalidateQueries({ queryKey })
}

const loadedInFeeds = (goalId: string, entryId: string) =>
  queryClient.getQueriesData<Feed>({ queryKey: feedKey(goalId) }).some(([, feed]) => feed?.pages.some((page) => page.entries.some((entry) => entry.id === entryId)))

export const inviteQuery = (code: string) =>
  queryOptions({ queryKey: ['invite', code], queryFn: () => api<InvitePreview>(`/invites/${code}`) })

export const notificationsQuery = () =>
  queryOptions({ queryKey: ['notifications'], queryFn: () => api<NotificationConfig>('/notifications') })
