import type { Hono } from 'hono'
import { type AppEnv, insertUser, sameOriginUrl, startSession, userIdByEmail } from './auth'

const DEV_EMAIL_DOMAIN = 'dev.test'
const HANDLE = /^[a-z0-9-]{1,32}$/

/**
 * Local development only: index.ts calls this behind `import.meta.env.DEV`, so production builds drop it entirely.
 * GET /auth/dev?as=alice&next=/g/... signs in as alice@dev.test, creating the user on first use.
 */
export function addDevLogin(app: Hono<AppEnv>) {
  app.get('/auth/dev', async (c) => {
    const handle = (c.req.query('as') ?? 'alice').toLowerCase()
    if (!HANDLE.test(handle)) return c.text('Use ?as= with letters, numbers or dashes', 400)
    const email = `${handle}@${DEV_EMAIL_DOMAIN}`
    const name = handle.charAt(0).toUpperCase() + handle.slice(1)
    const id = (await userIdByEmail(c.env.DB, email)) ?? (await insertUser(c.env.DB, { email, name }))
    await startSession(c, id)
    return c.redirect(sameOriginUrl(c, c.req.query('next')))
  })
}
