import type { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localD1 } from '../scripts/local-d1'
import { type AppEnv, auth } from '../worker/auth'
import { emailAuth, networkOf, purgeExpiredSignIns } from '../worker/email-auth'
import { migratedDatabase } from './harness'

let sqlite: DatabaseSync
let env: Env
const send = vi.fn(async () => {})
const outside = vi.fn(async (_url: string | Request, _init?: RequestInit) => Response.json({ success: true }))
const app = new Hono<AppEnv>().route('/auth', auth).route('/email', emailAuth)
const count = (table: string) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n

beforeEach(() => {
  sqlite = migratedDatabase()
  env = {
    DB: localD1(sqlite), EMAIL: { send }, LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) },
    GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret',
  } as unknown as Env
  send.mockClear()
  vi.stubGlobal('fetch', outside.mockReset().mockImplementation(async () => Response.json({ success: true })))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  sqlite.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('asking for an email code', () => {
  const start = (email: string, ip = '203.0.113.7', token?: string) =>
    app.request('/email/start', { method: 'POST', body: JSON.stringify({ email, token }), headers: { 'cf-connecting-ip': ip } }, env)

  it('stops one network long before it can use up everyone\'s allowance', async () => {
    for (let i = 0; i < 10; i++) expect((await start(`person${i}@example.org`)).status).toBe(204)
    expect((await start('eleventh@example.org')).status).toBe(429)
    expect((await start('eleventh@example.org', '198.51.100.1')).status).toBe(204)
    expect(send).toHaveBeenCalledTimes(11)
  })

  it('counts an IPv6 connection as one network and keeps no address', async () => {
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7')
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe(networkOf('2001:db8:1:2:bbbb:cccc:dddd:eeee'))
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0')
    expect(networkOf('2001:db8:1:2::')).not.toBe(networkOf('2001:db8:1:3::'))
    await start('a@example.org')
    expect(JSON.stringify(sqlite.prepare('SELECT * FROM send_budget').all())).not.toContain('203.0.113')
  })

  it('needs a passing bot check once a secret is set', async () => {
    env.TURNSTILE_SECRET_KEY = 'secret'
    expect((await start('a@example.org')).status).toBe(400)
    expect(outside).not.toHaveBeenCalled()

    outside.mockImplementationOnce(async () => Response.json({ success: false }))
    expect((await start('a@example.org', undefined, 'bad')).status).toBe(400)
    outside.mockImplementationOnce(async () => { throw new TypeError('unreachable') })
    expect((await start('a@example.org', undefined, 'token')).status).toBe(400)
    expect(send).not.toHaveBeenCalled()

    expect((await start('a@example.org', undefined, 'good')).status).toBe(204)
    expect(JSON.parse(String(outside.mock.lastCall![1]!.body))).toMatchObject({ secret: 'secret', response: 'good' })
  })

  it('answers a malformed request with 400', async () => {
    expect((await app.request('/email/start', { method: 'POST', body: '{oops' }, env)).status).toBe(400)
  })
})

describe('coming back from Google', () => {
  const claims = { sub: 'google-1', email: 'victim@corp.test', email_verified: true, name: 'Vic' }
  const jwt = (payload: object) => ['{}', JSON.stringify(payload), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
  const callback = (query: string, payload: object = claims) => {
    outside.mockImplementation(async () => Response.json({ access_token: 'x', token_type: 'Bearer', id_token: jwt(payload) }))
    const cookie = `oauth_state=s; oauth_verifier=v; oauth_next=${encodeURIComponent('https://tally.ianm.app/join/abc')}`
    return app.request(`https://tally.ianm.app/auth/google/callback?${query}`, { headers: { cookie } }, env)
  }

  it('signs in and returns to the page they left', async () => {
    const response = await callback('code=c&state=s')
    expect(response.headers.get('location')).toBe('https://tally.ianm.app/join/abc')
    expect(response.headers.get('set-cookie')).toMatch(/session=\w+;.*Secure/)
    expect(count('sessions')).toBe(1)
  })

  it('refuses an address Google has not verified, so nobody can claim it ahead of its owner', async () => {
    const response = await callback('code=c&state=s', { ...claims, email_verified: false })
    expect(response.headers.get('location')).toBe('https://tally.ianm.app/join/abc?sign-in=unverified')
    expect([count('users'), count('sessions')]).toEqual([0, 0])
  })

  it('returns quietly from a cancelled sign-in and with a reason from a failed one', async () => {
    expect((await callback('error=access_denied&state=s')).headers.get('location')).toBe('https://tally.ianm.app/join/abc')
    expect((await callback('code=c&state=other')).headers.get('location')).toBe('https://tally.ianm.app/join/abc?sign-in=failed')
  })

  it('returns to the page they left when they finish too late', async () => {
    const started = await app.request('https://tally.ianm.app/auth/google?next=%2Fnew%3Fname%3DPlank', {}, env)
    const maxAge = (cookie: string) => Number(cookie.match(/Max-Age=(\d+)/)![1])
    const kept = started.headers.getSetCookie().filter((cookie) => maxAge(cookie) > 3600)
    const response = await app.request('https://tally.ianm.app/auth/google/callback?code=c&state=s', { headers: { cookie: kept.map((cookie) => cookie.split(';')[0]).join('; ') } }, env)
    expect(response.headers.get('location')).toBe('https://tally.ianm.app/new?name=Plank&sign-in=failed')
    expect(count('sessions')).toBe(0)
  })

  it('sends a broken or foreign return address home', async () => {
    for (const next of ['http://[', 'https://evil.example/', '//evil.example']) {
      const response = await app.request(`https://tally.ianm.app/auth/google?next=${encodeURIComponent(next)}`, {}, env)
      expect(response.status).toBe(302)
      expect(decodeURIComponent(response.headers.get('set-cookie')!)).toContain('oauth_next=https://tally.ianm.app/;')
    }
  })
})

it('clears out expired sessions and leaves live ones', async () => {
  sqlite.exec(`INSERT INTO users (id,name,email,google_sub,created_at) VALUES ('u','U','u','u',1);
    INSERT INTO sessions VALUES ('dead','u',1),('live','u',${Date.now() + 60_000})`)
  await purgeExpiredSignIns(env)
  expect(sqlite.prepare('SELECT id FROM sessions').all().map((r) => r.id)).toEqual(['live'])
})
