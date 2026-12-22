import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { Hono } from 'hono'
import { localD1 } from '../scripts/local-d1'
import { api } from '../worker/api'
import type { AppEnv } from '../worker/auth'

/** An empty database with every migration applied. */
export function migratedDatabase() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync('migrations').sort()) sqlite.exec(readFileSync('migrations/' + file, 'utf8'))
  return sqlite
}

/** Stands in for the groups' live connections, and keeps what each was told: `[groupId, event, except]`, or `[groupId, 'remove', userId]`. */
export function fakeLive() {
  const sent: unknown[][] = []
  const LIVE = {
    idFromName: (name: string) => name,
    get: (groupId: string) => ({
      publish: async (event: unknown, except?: string) => void sent.push([groupId, event, except]),
      remove: async (userId: string) => void sent.push([groupId, 'remove', userId]),
      fetch: async (url: string) => {
        sent.push([groupId, 'connect', new URL(url).search])
        return new Response('connected')
      },
    }),
  }
  return { LIVE, sent }
}

/** Calls the API as `userId`, and waits for whatever it leaves running. */
export async function callApi(sqlite: DatabaseSync, userId: string, path: string, method = 'GET', body?: unknown, { live = fakeLive(), headers = {} as Record<string, string> } = {}) {
  const app = new Hono<AppEnv>()
  app.use(async (c, next) => {
    c.set('user', { id: userId, name: 'Alice', email: 'alice@example.org', avatarUrl: null })
    await next()
  })
  app.route('/', api)
  const work: Promise<unknown>[] = []
  const response = await app.request(
    path,
    { method, headers, body: typeof body === 'string' ? body : body && JSON.stringify(body) },
    { DB: localD1(sqlite), LIVE: live.LIVE, WRITE_RATE_LIMITER: { limit: () => ({ success: true }) } },
    { waitUntil: (p: Promise<unknown>) => work.push(p) } as unknown as ExecutionContext,
  )
  await Promise.all(work)
  return response
}
