import type { Context, Next } from 'hono'
import { getCookie } from 'hono/cookie'
import { trackSitePage } from './analytics'
import { type AppEnv, SESSION_COOKIE } from './auth'

/**
 * The marketing site (site/) is a separate Worker that shares this address for now. This file is everything the app
 * knows about it. When the app moves to its own address, delete it, its two uses in index.ts and the SITE binding.
 */
export async function marketingSite(c: Context<AppEnv>) {
  const response = await c.env.SITE.fetch(c.req.raw)
  trackSitePage(c, response)
  return response
}

/** Someone with a session opens the app at /, and everyone else sees the marketing site. */
export async function signedOutHome(c: Context<AppEnv>, next: Next) {
  if (getCookie(c, SESSION_COOKIE)) await next()
  else c.res = await marketingSite(c)
  c.res = new Response(c.res.body, c.res)
  c.res.headers.set('Cache-Control', 'private, no-cache')
  c.res.headers.append('Vary', 'Cookie')
}
