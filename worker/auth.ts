import { decodeIdToken, generateCodeVerifier, generateState, Google } from 'arctic'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { SIGN_IN_PROBLEM_PARAM, type SignInProblem, type User } from '../shared/api'
import { DAY_MS } from '../shared/dates'
import { pageKind, track } from './analytics'

export type AppEnv = { Bindings: Env; Variables: { user: User | null } }

export const SESSION_COOKIE = 'session'
export const UPLOADED_AVATAR_PREFIX = '/avatars/'
const EMAIL_ONLY_PREFIX = 'email:'
const SESSION_TTL_MS = 30 * DAY_MS
const SESSION_RENEW_WITHIN_MS = 15 * DAY_MS
const OAUTH_COOKIE_MAX_AGE_S = 600
// Outlives the sign-in itself, so finishing too late still leads back to the page they left.
const OAUTH_NEXT_MAX_AGE_S = DAY_MS / 1000

type GoogleClaims = { sub: string; email: string; email_verified?: boolean; hd?: string; name?: string; picture?: string }

type SessionRow = {
  expires_at: number
  id: string
  name: string
  email: string
  avatar_url: string | null
}

function cookieOptions(c: Context, maxAgeSeconds: number) {
  return {
    path: '/',
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax' as const,
    maxAge: maxAgeSeconds,
  }
}

function googleClient(c: Context<AppEnv>) {
  const redirectUri = `${new URL(c.req.url).origin}/auth/google/callback`
  return new Google(c.env.GOOGLE_CLIENT_ID, c.env.GOOGLE_CLIENT_SECRET, redirectUri)
}

export function sameOriginUrl(c: Context, next: string | undefined): string {
  const origin = new URL(c.req.url).origin
  const target = URL.parse(next ?? '/', origin)
  return target?.origin === origin ? target.href : `${origin}/`
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

const randomToken = () => toHex(crypto.getRandomValues(new Uint8Array(24)))

export async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}

const sessionIdFor = sha256Hex

export async function startSession(c: Context<AppEnv>, userId: string) {
  const token = randomToken()
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sessionIdFor(token), userId, Date.now() + SESSION_TTL_MS)
    .run()
  setCookie(c, SESSION_COOKIE, token, cookieOptions(c, SESSION_TTL_MS / 1000))
}

export async function userIdByEmail(db: D1Database, email: string): Promise<string | null> {
  const row = await db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) ORDER BY created_at LIMIT 1').bind(email).first<{ id: string }>()
  return row?.id ?? null
}

export const currentUser = (c: Context<AppEnv>) => c.get('user')!

/** startedFrom is the address of the page they signed up on. */
export async function insertUser(c: Context<AppEnv>, user: { email: string; googleSub?: string; name?: string; avatarUrl?: string }, startedFrom?: string) {
  const id = crypto.randomUUID()
  await c.env.DB
    .prepare('INSERT INTO users (id, google_sub, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, user.googleSub ?? `${EMAIL_ONLY_PREFIX}${id}`, user.email, user.name ?? '', user.avatarUrl ?? null, Date.now())
    .run()
  track(c, 'signed_up', { method: user.googleSub ? 'google' : 'email', started_from: pageKind(startedFrom) }, id)
  return id
}

const googleOwnsEmail = (claims: GoogleClaims) => claims.email.toLowerCase().endsWith('@gmail.com') || !!claims.hd

async function googleUserId(c: Context<AppEnv>, claims: GoogleClaims, startedFrom: string): Promise<string> {
  const db = c.env.DB
  const refresh = (where: string, key: string) =>
    db
      .prepare(
        `UPDATE users SET google_sub = ?1, email = ?2,
           name = CASE WHEN name = '' THEN ?3 ELSE name END,
           avatar_url = CASE WHEN avatar_url IS NULL OR avatar_url LIKE '${UPLOADED_AVATAR_PREFIX}%' THEN avatar_url ELSE ?4 END
         WHERE ${where} RETURNING id`,
      )
      .bind(claims.sub, claims.email, claims.name ?? '', claims.picture ?? null, key)
      .first<{ id: string }>()
  const linked =
    (await refresh('google_sub = ?5', claims.sub)) ??
    (googleOwnsEmail(claims)
      ? await refresh(`id = (SELECT id FROM users WHERE lower(email) = lower(?5) AND google_sub LIKE '${EMAIL_ONLY_PREFIX}%' ORDER BY created_at LIMIT 1)`, claims.email)
      : null)
  return linked?.id ?? insertUser(c, { email: claims.email, googleSub: claims.sub, name: claims.name, avatarUrl: claims.picture }, startedFrom)
}

export const loadUser = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', null)
  const token = getCookie(c, SESSION_COOKIE)
  if (token) {
    const sessionId = await sessionIdFor(token)
    const now = Date.now()
    const row = await c.env.DB.prepare(
      `SELECT s.expires_at, u.id, u.name, u.email, u.avatar_url
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
      .bind(sessionId, now)
      .first<SessionRow>()
    if (row) {
      c.set('user', { id: row.id, name: row.name, email: row.email, avatarUrl: row.avatar_url })
      if (row.expires_at - now < SESSION_RENEW_WITHIN_MS) {
        await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(now + SESSION_TTL_MS, sessionId).run()
        setCookie(c, SESSION_COOKIE, token, cookieOptions(c, SESSION_TTL_MS / 1000))
      }
    }
  }
  await next()
})

export const auth = new Hono<AppEnv>()

auth.get('/google', (c) => {
  const state = generateState()
  const verifier = generateCodeVerifier()
  const url = googleClient(c).createAuthorizationURL(state, verifier, ['openid', 'profile', 'email'])
  url.searchParams.set('prompt', 'select_account')
  const options = cookieOptions(c, OAUTH_COOKIE_MAX_AGE_S)
  setCookie(c, 'oauth_state', state, options)
  setCookie(c, 'oauth_verifier', verifier, options)
  setCookie(c, 'oauth_next', sameOriginUrl(c, c.req.query('next')), cookieOptions(c, OAUTH_NEXT_MAX_AGE_S))
  return c.redirect(url.toString())
})

auth.get('/google/callback', async (c) => {
  const { code, state, error } = c.req.query()
  const storedState = getCookie(c, 'oauth_state')
  const verifier = getCookie(c, 'oauth_verifier')
  const next = sameOriginUrl(c, getCookie(c, 'oauth_next'))
  for (const name of ['oauth_state', 'oauth_verifier', 'oauth_next']) deleteCookie(c, name, { path: '/' })

  // Back to the page they came from. The app explains what went wrong, and says nothing if they chose to cancel.
  const backWith = (problem: SignInProblem) => {
    const url = new URL(next)
    url.searchParams.set(SIGN_IN_PROBLEM_PARAM, problem)
    return c.redirect(url.href)
  }

  if (error === 'access_denied') return c.redirect(next)
  if (!code || !state || !verifier || state !== storedState) return backWith('failed')

  let claims: GoogleClaims
  try {
    const tokens = await googleClient(c).validateAuthorizationCode(code, verifier)
    claims = decodeIdToken(tokens.idToken()) as GoogleClaims
  } catch {
    return backWith('failed')
  }
  // Anyone can open a Google account under an address they do not own. Taking it would hand them that person's account later.
  if (claims.email_verified !== true) return backWith('unverified')

  await startSession(c, await googleUserId(c, claims, next))
  return c.redirect(next)
})

export const clearSessionCookie = (c: Context) => deleteCookie(c, SESSION_COOKIE, { path: '/' })

auth.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sessionIdFor(token)).run()
  clearSessionCookie(c)
  return c.body(null, 204)
})
