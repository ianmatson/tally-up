import { buildPushHTTPRequest } from '@pushforge/builder'
import { todayIn, wallClockMs } from '../shared/dates'
import { ADMIN_EMAIL } from './alerts'

export type PushPayload = { title: string; body: string; url: string; tag: string }

export type NotificationKind = 'contributions' | 'comments'

type SubscriptionRow = { user_id: string; endpoint: string; p256dh: string; auth: string }
type Delivery = { subscription: SubscriptionRow; payload: PushPayload }

const DAY_SECONDS = 86_400
const REMINDER_WINDOW_MINUTES = 60
const GONE_STATUSES = new Set([404, 410])
const SEND_TIMEOUT_MS = 10_000
// A Worker opens six connections at a time and queues the rest, and a queued send's timeout is already running.
const SENDS_AT_ONCE = 50

/** Sends one push. Returns the push service's status, or null when it could not be sent at all. Never throws. */
async function send(env: Env, { subscription, payload }: Delivery): Promise<number | null> {
  try {
    const request = await buildPushHTTPRequest({
      privateJWK: env.VAPID_PRIVATE_KEY,
      subscription: { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      message: { payload, adminContact: `mailto:${ADMIN_EMAIL}`, options: { ttl: DAY_SECONDS, urgency: 'normal' } },
    })
    const response = await fetch(request.endpoint, {
      method: 'POST', headers: request.headers, body: request.body, redirect: 'manual', signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    if (!response.ok && !GONE_STATUSES.has(response.status)) console.error('Push failed', response.status, await response.text())
    return response.status
  } catch (error) {
    console.error('Push failed', error)
    return null
  }
}

/** Sends every push it can. One device's failure never costs another its notification. Returns how many were accepted. */
async function deliver(env: Env, deliveries: Delivery[]): Promise<number> {
  let accepted = 0
  const gone: string[] = []
  for (let i = 0; i < deliveries.length; i += SENDS_AT_ONCE) {
    const batch = deliveries.slice(i, i + SENDS_AT_ONCE)
    const statuses = await Promise.all(batch.map((delivery) => send(env, delivery)))
    statuses.forEach((status, j) => {
      if (status === null) return
      if (GONE_STATUSES.has(status)) gone.push(batch[j].subscription.endpoint)
      else if (status >= 200 && status < 300) accepted++
    })
  }
  if (gone.length) {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone)).run()
  }
  return accepted
}

const SUBSCRIPTIONS_SQL = 'SELECT p.user_id, p.endpoint, p.p256dh, p.auth FROM push_subscriptions p WHERE p.user_id IN (SELECT value FROM json_each(?))'

export async function notifyUsers(env: Env, kind: NotificationKind | null, userIds: string[], payload: PushPayload): Promise<number> {
  if (userIds.length === 0) return 0
  const optIn = kind ? ` AND EXISTS (SELECT 1 FROM notification_settings s WHERE s.user_id = p.user_id AND s.${kind} = 1)` : ''
  const { results } = await env.DB.prepare(SUBSCRIPTIONS_SQL + optIn).bind(JSON.stringify(userIds)).all<SubscriptionRow>()
  return deliver(env, results.map((subscription) => ({ subscription, payload })))
}

type ReminderUser = { user_id: string; reminder_minute: number; reminder_days: number; timezone: string; reminder_sent_on: string | null }
type ReminderGroup = { user_id: string; id: string; name: string; timezone: string; start_date: string; end_date: string; last_logged: string | null }

function localClock(timeZone: string, now: Date) {
  const wall = new Date(wallClockMs(timeZone, now))
  return { date: wall.toISOString().slice(0, 10), weekday: wall.getUTCDay(), minute: wall.getUTCHours() * 60 + wall.getUTCMinutes() }
}

type Clock = ReturnType<typeof localClock>

function isDue(user: ReminderUser, clock: Clock): boolean {
  const minutesLate = clock.minute - user.reminder_minute
  return (
    user.reminder_sent_on !== clock.date &&
    (user.reminder_days & (1 << clock.weekday)) !== 0 &&
    minutesLate >= 0 &&
    minutesLate < REMINDER_WINDOW_MINUTES
  )
}

/** The groups each of these members has not logged for today, by member. */
async function groupsToLog(env: Env, userIds: string[], now: Date): Promise<Map<string, ReminderGroup[]>> {
  const { results } = await env.DB.prepare(
    `SELECT m.user_id, g.id, g.name, g.timezone, go.start_date, go.end_date,
       (SELECT MAX(e.date) FROM entries e WHERE e.goal_id = go.id AND e.user_id = m.user_id) AS last_logged
     FROM memberships m
     JOIN groups g ON g.id = m.group_id
     JOIN goals go ON go.group_id = g.id AND go.archived_at IS NULL
     WHERE m.user_id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(userIds))
    .all<ReminderGroup>()
  const byUser = new Map<string, ReminderGroup[]>()
  for (const group of results) {
    const today = todayIn(group.timezone, now)
    if (today < group.start_date || today > group.end_date || group.last_logged === today) continue
    byUser.set(group.user_id, [...(byUser.get(group.user_id) ?? []), group])
  }
  return byUser
}

function reminderPayload(groups: ReminderGroup[]): PushPayload {
  if (groups.length === 1) {
    return { title: 'Time to tally up', body: `Nothing logged for ${groups[0].name} today. Add today's work.`, url: `/g/${groups[0].id}`, tag: 'reminder' }
  }
  return { title: 'Time to tally up', body: `Nothing logged today for ${groups.map((g) => g.name).join(', ')}.`, url: '/groups', tag: 'reminder' }
}

export async function sendReminders(env: Env, now = new Date()) {
  const { results } = await env.DB.prepare(
    `SELECT s.user_id, s.reminder_minute, s.reminder_days, s.timezone, s.reminder_sent_on FROM notification_settings s
     WHERE s.reminders = 1 AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = s.user_id)`,
  ).all<ReminderUser>()
  const due = results
    .map((user) => ({ userId: user.user_id, clock: localClock(user.timezone, now), user }))
    .filter(({ user, clock }) => isDue(user, clock))
    .map(({ userId, clock }) => ({ userId, date: clock.date }))
  if (due.length === 0) return
  // The same few queries however many members are due, so a popular reminder time cannot reach the per-run query limit.
  // Marked before sending: a run that dies halfway should cost a reminder, not repeat one.
  await env.DB.prepare(`UPDATE notification_settings SET reminder_sent_on = json_extract(due.value, '$.date')
    FROM json_each(?) AS due WHERE user_id = json_extract(due.value, '$.userId')`).bind(JSON.stringify(due)).run()
  const groups = await groupsToLog(env, due.map(({ userId }) => userId), now)
  if (groups.size === 0) return
  const subscriptions = await env.DB.prepare(SUBSCRIPTIONS_SQL).bind(JSON.stringify([...groups.keys()])).all<SubscriptionRow>()
  await deliver(env, subscriptions.results.map((subscription) => ({ subscription, payload: reminderPayload(groups.get(subscription.user_id)!) })))
}
