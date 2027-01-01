import { randomBytes, webcrypto } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localD1 } from '../scripts/local-d1'
import { sendReminders } from '../worker/notifications'
import { callApi, migratedDatabase } from './harness'

const NOW = new Date('2026-12-10T19:05Z')
const MEMBERS = ['a', 'b', 'c', 'd']

let sqlite: DatabaseSync
let env: Env
let statements = 0
const push = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }))
const reached = () => push.mock.calls.map(([url]) => url.split('/').at(-1)).sort()
const marked = () => sqlite.prepare('SELECT user_id FROM notification_settings WHERE reminder_sent_on IS NOT NULL ORDER BY 1').all().map((r) => r.user_id)

async function browserKeys() {
  const pair = (await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const point = await webcrypto.subtle.exportKey('raw', pair.publicKey)
  return { p256dh: Buffer.from(point as ArrayBuffer).toString('base64url'), auth: randomBytes(16).toString('base64url') }
}

beforeEach(async () => {
  vi.stubGlobal('fetch', push.mockReset().mockImplementation(async () => new Response(null, { status: 201 })))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sqlite = migratedDatabase()
  const signing = (await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  const db = localD1(sqlite)
  statements = 0
  const counted = { ...db, prepare: (sql: string) => (statements++, db.prepare(sql)) }
  env = { DB: counted, VAPID_PRIVATE_KEY: JSON.stringify(await webcrypto.subtle.exportKey('jwk', signing.privateKey)) } as unknown as Env
  for (const id of MEMBERS) sqlite.prepare('INSERT INTO users (id,name,email,google_sub,created_at) VALUES (?,?,?,?,1)').run(id, id, `${id}@example.org`, id)
  sqlite.exec(`
    INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g','Team','a','UTC','code',1);
    INSERT INTO goals (id, group_id, name, start_date, end_date, archived_at, created_at) VALUES ('go','g','Goal','2026-12-01','2026-12-31',NULL,1);
  `)
  for (const id of MEMBERS) {
    const { p256dh, auth } = await browserKeys()
    sqlite.prepare("INSERT INTO memberships (group_id,user_id,joined_at) VALUES ('g',?,1)").run(id)
    sqlite.prepare('INSERT INTO push_subscriptions VALUES (?,?,?,?,1)').run(`https://fcm.googleapis.com/fcm/send/${id}`, id, p256dh, auth)
    sqlite.prepare('INSERT INTO notification_settings (user_id) VALUES (?)').run(id)
  }
})
afterEach(() => {
  sqlite.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reminders', () => {
  it('reach everyone else when one device has keys that cannot be used', async () => {
    sqlite.exec("UPDATE push_subscriptions SET p256dh='x', auth='x' WHERE user_id='a'")
    await sendReminders(env, NOW)
    expect(reached()).toEqual(['b', 'c', 'd'])
  })

  it('reach everyone else when a push service is down, and forget devices that are gone', async () => {
    push.mockImplementation(async (url) => {
      if (url.endsWith('/a')) throw new TypeError('Network connection lost')
      return new Response(null, { status: url.endsWith('/b') ? 410 : 201 })
    })
    await sendReminders(env, NOW)
    expect(reached()).toEqual(['a', 'b', 'c', 'd'])
    expect(sqlite.prepare('SELECT user_id FROM push_subscriptions ORDER BY 1').all().map((r) => r.user_id)).toEqual(['a', 'c', 'd'])
  })

  it('go once a day, only to members who have not logged and chose this time', async () => {
    sqlite.exec(`
      INSERT INTO entries (id,goal_id,user_id,date,occurred_at,created_at) VALUES ('today','go','a','2026-12-10',1,1),('before','go','b','2026-12-09',1,1);
      UPDATE notification_settings SET reminder_minute = 480 WHERE user_id='c';
    `)
    await sendReminders(env, NOW)
    expect(reached()).toEqual(['b', 'd'])
    expect(marked()).toEqual(['a', 'b', 'd'])
    await sendReminders(env, NOW)
    expect(push).toHaveBeenCalledTimes(2)
  })

  it('cost the same number of queries however many members are due', async () => {
    await sendReminders(env, NOW)
    expect(reached()).toEqual(MEMBERS)
    expect(statements).toBe(4)
  })
})

describe('saving a push subscription', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/new'
  const save = (keys: unknown) => callApi(sqlite, 'a', '/push-subscriptions', 'POST', { endpoint, keys, timezone: 'UTC' })

  it('accepts what a browser sends and refuses keys no push could be encrypted with', async () => {
    const keys = await browserKeys()
    expect((await save(keys)).status).toBe(204)
    for (const bad of [{ p256dh: 'x', auth: 'x' }, { ...keys, auth: 'short' }, { ...keys, p256dh: keys.p256dh.slice(1) }, { p256dh: 1, auth: null }]) {
      expect((await save(bad)).status).toBe(400)
    }
  })
})
