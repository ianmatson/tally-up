import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localD1 } from '../scripts/local-d1'
import { LIVE_CLIENT_HEADER } from '../shared/live'
import { answerMention, startMention } from '../worker/commissioner'
import { GroupLive } from '../worker/live'
import { callApi, fakeLive, migratedDatabase } from './harness'

let db: DatabaseSync
let live: ReturnType<typeof fakeLive>
const DAY = Date.parse('2026-12-05T09:00Z')

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-10T12:00Z'), toFake: ['Date'] })
  live = fakeLive()
  db = migratedDatabase()
  db.exec(`INSERT INTO users (id, name, email, google_sub, created_at) VALUES ('a','Ana','a','a',0), ('b','Ben','b','b',0), ('outsider','Olu','o','o',0);
    INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g','Team','a','UTC','code',0);
    INSERT INTO memberships (group_id, user_id, joined_at, role) VALUES ('g','a',0,'admin'), ('g','b',1,'member');
    INSERT INTO goals (id, group_id, name, start_date, end_date, created_at) VALUES ('go','g','Goal','2026-12-01','2026-12-31',0);
    INSERT INTO components (id, goal_id, name, unit, target, weight, position) VALUES ('p','go','Pushups','reps',100,100,0);
    INSERT INTO entries (id, goal_id, user_id, date, occurred_at, created_at) VALUES ('e','go','a','2026-12-05',${DAY},${DAY});
    INSERT INTO entry_amounts VALUES ('e','p',5);
    INSERT INTO comments (id, entry_id, user_id, body, created_at) VALUES ('c','e','a','Nice',1);`)
})
afterEach(() => {
  db.close()
  vi.useRealTimers()
})

const call = (path: string, method = 'GET', body?: unknown, user = 'a', headers = {}) =>
  callApi(db, user, path, method, body, { live, headers: { [LIVE_CLIENT_HEADER]: 'tab1', ...headers } })

describe('telling a group what changed', () => {
  const log = { amounts: [{ componentId: 'p', amount: 9 }], occurredAt: DAY, note: null }
  const entry = { type: 'entry', goalId: 'go', entryId: 'e' }
  const thread = { type: 'thread', goalId: 'go', entryId: 'e' }

  it.each([
    ['/entries/e', 'PUT', log, entry],
    ['/entries/e', 'DELETE', undefined, entry],
    ['/entries/e/photo', 'DELETE', undefined, thread],
    ['/entries/e/comments', 'POST', { body: 'Hi' }, thread],
    ['/comments/c', 'DELETE', undefined, thread],
    ['/entries/e/reactions/🔥', 'PUT', undefined, thread],
    ['/entries/e/reactions/🔥', 'DELETE', undefined, thread],
    ['/groups/g', 'PATCH', { name: 'New name' }, { type: 'group' }],
  ])('%s %s', async (path, method, body, event) => {
    expect((await call(path, method, body)).ok).toBe(true)
    expect(live.sent).toEqual([['g', event, 'tab1']])
  })

  it('names a new log', async () => {
    const { id } = await (await call('/goals/go/entries', 'POST', log)).json()
    expect(live.sent).toEqual([['g', { ...entry, entryId: id }, 'tab1']])
  })

  it('says nothing when a change is refused', async () => {
    expect((await call('/entries/e/comments', 'POST', { body: 'Hi' }, 'outsider')).status).toBe(404)
    expect((await call('/entries/e', 'DELETE', undefined, 'b')).status).toBe(403)
    expect(live.sent).toEqual([])
  })

  it('disconnects someone who is removed, leaves or deletes their account, before telling the rest', async () => {
    const removal = [['g', 'remove', 'b'], ['g', { type: 'all' }, undefined]]
    await call('/groups/g/members/b', 'DELETE')
    expect(live.sent.splice(0)).toEqual(removal)
    db.exec("INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g','b',1)")
    await call('/groups/g/membership', 'DELETE', undefined, 'b')
    expect(live.sent.splice(0)).toEqual(removal)
    db.exec("INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g','b',1)")
    expect((await call('/me', 'DELETE', { userId: 'b' }, 'b')).status).toBe(204)
    expect(live.sent).toEqual(removal)
  })

  it('announces a Commissioner reply to everyone, and also one that failed', async () => {
    db.exec("INSERT INTO achievement_groups VALUES (1,'g'); INSERT INTO commissioner_groups VALUES ('g','s')")
    const scope = { actor: 'a', groupId: 'g', goalId: 'go', timezone: 'UTC', session: 's' }
    const id = await startMention(localD1(db), { commentId: 'c' }, scope)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await answerMention({ DB: localD1(db), LIVE: live.LIVE } as unknown as Env, scope, id!, { entryId: 'e', message: 'Nice' }, async () => {
      throw new Error('down')
    })
    expect(live.sent).toEqual([['g', thread, undefined]])
  })
})

describe('connecting', () => {
  const upgrade = { upgrade: 'websocket', origin: 'http://localhost' }
  const connect = (user = 'a', headers: Record<string, string> = upgrade, client = 'tab1') => call(`/groups/g/live?client=${client}`, 'GET', undefined, user, headers)

  it('lets a member in under their own ID', async () => {
    expect((await connect('b')).status).toBe(200)
    expect(live.sent).toEqual([['g', 'connect', '?user=b&client=tab1']])
  })

  it('refuses people outside the group, other sites and plain requests', async () => {
    expect((await connect('outsider')).status).toBe(404)
    expect((await connect('a', { ...upgrade, origin: 'https://evil.example' })).status).toBe(403)
    expect((await connect('a', { upgrade: 'websocket' })).status).toBe(403)
    expect((await connect('a', { origin: 'http://localhost' })).status).toBe(426)
    expect((await connect('a', upgrade, '')).status).toBe(400)
    expect(live.sent).toEqual([])
  })
})

describe('a group’s connections', () => {
  function room() {
    vi.stubGlobal('WebSocketRequestResponsePair', class {})
    const socket = (user: string, client: string) => ({ user, send: vi.fn(), close: vi.fn(), deserializeAttachment: () => client })
    const sockets = [socket('a', 'tab1'), socket('a', 'tab2'), socket('b', 'tab3')]
    const ctx = { setWebSocketAutoResponse() {}, getWebSockets: (tag?: string) => sockets.filter((s) => !tag || s.user === tag) }
    return { sockets, live: new GroupLive(ctx as unknown as DurableObjectState, {} as Env) }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('tells everyone but the app that made the change, even when one is closing', () => {
    const { sockets, live } = room()
    sockets[1].send.mockImplementation(() => { throw new Error('closing') })
    live.publish({ type: 'group' }, 'tab1')
    expect(sockets.map((s) => s.send.mock.calls)).toEqual([[], [['{"type":"group"}']], [['{"type":"group"}']]])
  })

  it('tells a removed member and closes only their connections', () => {
    const { sockets, live } = room()
    live.remove('a')
    expect(sockets.map((s) => s.send.mock.calls[0]?.[0])).toEqual(['{"type":"removed"}', '{"type":"removed"}', undefined])
    expect(sockets.map((s) => s.close.mock.calls.length)).toEqual([1, 1, 0])
  })
})
