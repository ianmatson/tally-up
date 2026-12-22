import type { Context, Next } from 'hono'
import { resolveRoute } from '$shared/routes'
import type { AppEnv } from './auth'

/**
 * The page that loads the app. Out of search results, but open to the crawlers that draw link previews. robots.txt
 * would have stopped both.
 */
export async function appShell(c: Context<AppEnv>): Promise<Response> {
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url))
  const response = new Response(page.body, page)
  response.headers.set('X-Robots-Tag', 'noindex')
  return response
}

/** The app's pages and files. Anything else goes on to the next handler. */
export async function appPage(c: Context<AppEnv>, next: Next) {
  if (resolveRoute(c.req.path).name !== 'not-found') return appShell(c)
  const file = await c.env.ASSETS.fetch(c.req.raw)
  return file.status === 404 ? next() : file
}
