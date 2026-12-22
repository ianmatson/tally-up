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

/** Calls the API as `userId`, and waits for whatever it leaves running. */
export async function callApi(sqlite: DatabaseSync, userId: string, path: string, method = 'GET', body?: unknown) {
  const app = new Hono<AppEnv>()
  app.use(async (c, next) => {
    c.set('user', { id: userId, name: 'Alice', email: 'alice@example.org', avatarUrl: null })
    await next()
  })
  app.route('/', api)
  const work: Promise<unknown>[] = []
  const response = await app.request(
    path,
    { method, body: typeof body === 'string' ? body : body && JSON.stringify(body) },
    { DB: localD1(sqlite), WRITE_RATE_LIMITER: { limit: () => ({ success: true }) } },
    { waitUntil: (p: Promise<unknown>) => work.push(p) } as unknown as ExecutionContext,
  )
  await Promise.all(work)
  return response
}
