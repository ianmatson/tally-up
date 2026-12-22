import { LIVE_PING, type LiveEvent } from '$shared/live'
import { LIVE_CLIENT } from './api'
import { mergeEvents } from './live-events'
import { allGoalsKey, goalQuery, groupQuery, queryClient, syncEntry } from './queries'

const BATCH_MS = 300
const PING_EVERY_MS = 30_000
const PONG_WITHIN_MS = 10_000
/** Leaves the connection up for a quick look at another app. */
const HIDDEN_GRACE_MS = 20_000
const MAX_RETRY_MS = 60_000

/** Whether other people's changes are arriving on their own right now. */
export const live = $state({ connected: false })

async function apply(groupId: string, events: LiveEvent[]) {
  const { all, group, goals, entries } = mergeEvents(events)
  if (all) queryClient.invalidateQueries({ queryKey: allGoalsKey })
  if (all || group) queryClient.invalidateQueries({ queryKey: groupQuery(groupId).queryKey })
  // Only the scores: the feeds sit under the same key, and each changed log goes into them on its own.
  for (const goalId of goals) queryClient.invalidateQueries({ queryKey: goalQuery(goalId).queryKey, exact: true })
  const synced = await Promise.allSettled(entries.map(({ goalId, entryId, added }) => syncEntry(goalId, entryId, added)))
  // Fall back to reloading the goal of any log that could not be loaded.
  synced.forEach((result, i) => result.status === 'rejected' && queryClient.invalidateQueries({ queryKey: goalQuery(entries[i].goalId).queryKey }))
}

/** Reloads what was loaded before `since`, as changes made while disconnected were never announced. */
function catchUp(groupId: string, since: number) {
  for (const queryKey of [allGoalsKey, groupQuery(groupId).queryKey]) {
    // One already on its way, from coming back to the app, is fresh enough.
    queryClient.invalidateQueries({ queryKey, predicate: (query) => query.state.dataUpdatedAt < since }, { cancelRefetch: false })
  }
}

/** Keeps a group up to date while its pages are open. Returns a function that disconnects. */
export function connectLive(groupId: string): () => void {
  let socket: WebSocket | undefined
  let attempts = 0
  let stopped = false
  let events: LiveEvent[] = []
  let retry: ReturnType<typeof setTimeout> | undefined
  let batch: ReturnType<typeof setTimeout> | undefined
  let hide: ReturnType<typeof setTimeout> | undefined
  let pong: ReturnType<typeof setTimeout> | undefined

  function disconnect() {
    clearTimeout(retry)
    clearTimeout(pong)
    retry = pong = undefined
    const old = socket
    socket = undefined
    live.connected = false
    old?.close()
  }

  function reconnectLater() {
    disconnect()
    if (stopped || document.hidden) return
    // Spread out, because a deployment disconnects everyone at once.
    retry = setTimeout(connect, Math.min(1000 * 2 ** attempts++, MAX_RETRY_MS) * (0.5 + Math.random() / 2))
  }

  function connect() {
    disconnect()
    const startedAt = Date.now()
    const url = new URL(`/api/groups/${groupId}/live?client=${LIVE_CLIENT}`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    const current = (socket = new WebSocket(url))
    current.onopen = () => {
      if (socket !== current) return
      attempts = 0
      live.connected = true
      catchUp(groupId, startedAt)
    }
    current.onmessage = ({ data }) => {
      if (socket !== current) return
      clearTimeout(pong)
      pong = undefined
      if (!data.startsWith('{')) return
      const event = JSON.parse(data) as LiveEvent
      if (event.type === 'removed') {
        stopped = true
        disconnect()
        // Finds out the group is gone, which shows the not-found page.
        queryClient.invalidateQueries({ queryKey: groupQuery(groupId).queryKey })
        return
      }
      events.push(event)
      batch ??= setTimeout(() => {
        batch = undefined
        apply(groupId, events.splice(0))
      }, BATCH_MS)
    }
    current.onclose = () => {
      if (socket === current) reconnectLater()
    }
  }

  /** A phone that changed networks can hold on to a dead connection without noticing. */
  function check() {
    if (socket?.readyState !== WebSocket.OPEN || pong) return
    socket.send(LIVE_PING)
    pong = setTimeout(reconnectLater, PONG_WITHIN_MS)
  }

  function onVisibility() {
    clearTimeout(hide)
    if (stopped) return
    if (document.hidden) hide = setTimeout(disconnect, HIDDEN_GRACE_MS)
    else if (socket) check()
    else connect()
  }

  function onOnline() {
    if (!stopped && !document.hidden) connect()
  }

  const ping = setInterval(() => document.hidden || check(), PING_EVERY_MS)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onOnline)
  if (!document.hidden) connect()

  return () => {
    stopped = true
    clearInterval(ping)
    clearTimeout(batch)
    clearTimeout(hide)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onOnline)
    disconnect()
  }
}
