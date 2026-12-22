import { describe, expect, it } from 'vitest'
import worker from '../worker/index'

const APP_FILES = ['/', '/sw.js']
const env = {
  ASSETS: {
    fetch: async (request: Request | URL) => {
      const { pathname } = new URL(request instanceof URL ? request : request.url)
      return APP_FILES.includes(pathname) ? new Response(`app ${pathname}`) : new Response(null, { status: 404 })
    },
  },
  SITE: { fetch: async (request: Request) => new Response(`site ${new URL(request.url).pathname}`, { headers: { 'Content-Security-Policy': "site's own" } }) },
} as unknown as Env
const get = (url: string, headers: Record<string, string> = {}) => (worker.fetch as (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>)(new Request(url, { headers }), env, { waitUntil() {} } as unknown as ExecutionContext)

it('moves plain HTTP and the old host to HTTPS, keeping the page', async () => {
  for (const url of ['http://tally.ianm.app/g/abc?x=1', 'https://tally-up.example.workers.dev/g/abc?x=1']) {
    const response = await get(url)
    expect([response.status, response.headers.get('location')]).toEqual([301, 'https://tally.ianm.app/g/abc?x=1'])
  }
})

it('serves HTTPS and local development directly, with security headers', async () => {
  for (const url of ['https://tally.ianm.app/groups', 'http://localhost:5173/groups']) {
    const response = await get(url)
    expect(response.status).toBe(200)
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  }
})

describe('sharing an address with the marketing site', () => {
  const at = (path: string, cookie?: string) => get(`https://tally.ianm.app${path}`, cookie ? { cookie } : {})

  it('opens the app for its own pages and files, signed in or not', async () => {
    for (const path of ['/sign-in', '/groups', '/settings', '/g/abc', '/g/abc/feed']) {
      const response = await at(path)
      expect([path, await response.text(), response.headers.get('x-robots-tag')]).toEqual([path, 'app /', 'noindex'])
    }
    expect(await (await at('/sw.js')).text()).toBe('app /sw.js')
  })

  it('leaves every other page to the site, under its own security policy', async () => {
    for (const path of ['/privacy', '/goals/pushups', '/g/abc/nonsense', '/no-such-page']) {
      const response = await at(path)
      expect([path, await response.text(), response.headers.get('x-robots-tag')]).toEqual([path, `site ${path}`, null])
      expect(response.headers.get('content-security-policy')).toBe("site's own")
    }
  })

  it('shows the site at / until there is a session, and never lets one stand in for the other', async () => {
    for (const [cookie, page] of [[undefined, 'site /'], ['session=abc', 'app /']]) {
      const response = await at('/', cookie)
      expect(await response.text()).toBe(page)
      expect(response.headers.get('cache-control')).toBe('private, no-cache')
      expect(response.headers.get('vary')).toContain('Cookie')
    }
  })

  it('keeps API calls away from the site', async () => {
    expect((await at('/api/nope')).status).toBe(401)
  })
})
