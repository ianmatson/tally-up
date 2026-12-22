import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { reportError, redactedPath } from './alerts'
import { trackGoalLink } from './analytics'
import { api } from './api'
import { appPage } from './app-shell'
import { type AppEnv, auth, loadUser } from './auth'
import { addDevLogin } from './dev-login'
import { emailAuth, purgeExpiredSignIns } from './email-auth'
import { invitePage } from './invite-page'
import { sendReminders } from './notifications'
import { purgePhotos } from './photos'
import { avatarImage } from './profile'
import { CANONICAL_ORIGIN, SECURITY_HEADERS } from './security-headers'
import { purgeSendBudget } from './send-budget'
import { marketingSite, signedOutHome } from './site'

export { GroupLive } from './live'

const LEGACY_HOST_SUFFIX = '.workers.dev'
const MAX_API_BODY_BYTES = 160_000
const PHOTO_UPLOAD_PATH = /^\/api\/entries\/[^/]+\/photo$/

const app = new Hono<AppEnv>()

app.use(async (c, next) => {
  const url = new URL(c.req.url)
  const plainHttp = url.protocol === 'http:' && url.hostname === new URL(CANONICAL_ORIGIN).hostname
  if (!plainHttp && !url.hostname.endsWith(LEGACY_HOST_SUFFIX)) return next()
  return c.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 301)
})
app.use(async (c, next) => {
  await next()
  // A WebSocket handshake cannot be rebuilt, and has no page to protect.
  if (c.res.status === 101) return
  c.res = new Response(c.res.body, c.res)
  // The marketing site sends its own.
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!c.res.headers.has(name)) c.res.headers.set(name, value)
})
app.use(csrf())
const apiBodyLimit = bodyLimit({ maxSize: MAX_API_BODY_BYTES, onError: (c) => c.json({ error: 'That request is too large' }, 413) })
app.use('/api/*', (c, next) => (PHOTO_UPLOAD_PATH.test(c.req.path) ? next() : apiBodyLimit(c, next)))
app.use('/api/*', loadUser)
if (import.meta.env.DEV) addDevLogin(app)
app.route('/auth', auth)
app.route('/api/auth/email', emailAuth)
app.route('/api', api)
app.get('/join/:code', invitePage)
app.get('/avatars/:userId', avatarImage)

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
app.get('/', signedOutHome)
app.get('/new', (c, next) => {
  trackGoalLink(c)
  return next()
})
app.get('*', appPage)
app.notFound(marketingSite)

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  c.executionCtx.waitUntil(reportError(c.env, `${c.req.method} ${redactedPath(c.req.path)}`, err))
  return c.json({ error: 'Something went wrong' }, 500)
})

/** Each job runs whatever happens to the others. */
const SCHEDULED_JOBS: Record<string, (env: Env) => Promise<unknown>> = {
  'Sending reminders': sendReminders,
  'Purging expired sign-ins': purgeExpiredSignIns,
  'Purging send budgets': (env) => purgeSendBudget(env.DB),
  'Purging photos': purgePhotos,
}

export default {
  fetch: app.fetch,
  scheduled: (_controller, env, ctx) => {
    for (const [name, job] of Object.entries(SCHEDULED_JOBS)) {
      ctx.waitUntil(job(env).catch((error) => reportError(env, name, error)))
    }
  },
} satisfies ExportedHandler<Env>
