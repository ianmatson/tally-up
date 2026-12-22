import { reserveSend } from './send-budget'

export const ADMIN_EMAIL = 'howdy@ian-matson.com'
const SENDER = { email: 'login@tally.ianm.app', name: 'Tally Up alerts' }
const ALERTS_PER_HOUR = 1
const QUIET_MS = 60 * 60_000
const MAX_MESSAGE = 500

let lastAlertAt = 0

/** Invite codes and IDs in a path would be a way into someone's group, so an alert never carries them. */
export const redactedPath = (path: string) =>
  path.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ':id').replace(/\/(join|invites)\/[^/]+/, '/$1/:code')

/** Logs an unexpected error and emails the operator about it, at most once an hour. Never throws. */
export async function reportError(env: Env, where: string, error: unknown, now = Date.now()) {
  console.error(where, error)
  if (now - lastAlertAt < QUIET_MS) return
  lastAlertAt = now
  // A database outage is worth an email too, so being unable to count alerts does not stop this one.
  if (!(await reserveSend(env.DB, 'alerts', ALERTS_PER_HOUR, now).catch(() => true))) return
  const message = (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, MAX_MESSAGE)
  await env.EMAIL.send({
    to: ADMIN_EMAIL,
    from: SENDER,
    subject: 'Tally Up hit an error',
    text: `${where}\n${message}\n\nThe full trace is in the Worker's logs in Cloudflare. You get at most one of these an hour, so check there for others.`,
  }).catch((failure) => console.error('Error alert failed', failure))
}
