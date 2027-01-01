import type { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localD1 } from '../scripts/local-d1'
import { LIMITS } from '../shared/limits'
import { redactedPath } from '../worker/alerts'
import { configure } from '../worker/commissioner'
import { callApi, migratedDatabase } from './harness'

let sqlite: DatabaseSync
const call = (path: string, method?: string, body?: unknown, user = 'a') => callApi(sqlite, user, path, method, body)
const rows = (sql: string) => sqlite.prepare(sql).all()

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-10T12:00Z'), toFake: ['Date'] })
  sqlite = migratedDatabase()
  sqlite.exec(`
    INSERT INTO users (id,name,email,google_sub,created_at) VALUES ('a','Alice','a','a',1),('b','Bob','b','b',1);
    INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g','Team','a','UTC','code',1),('dg','Titles','a','UTC','dgcode',1);
    INSERT INTO memberships (group_id,user_id,joined_at,role) VALUES ('g','a',1,'admin'),('dg','a',1,'admin');
    INSERT INTO achievement_groups VALUES (1,'dg');
    INSERT INTO goals (id, group_id, name, start_date, end_date, archived_at, created_at) VALUES ('go','g','Goal','2026-12-01','2026-12-31',NULL,1),('dgo','dg','Goal','2026-12-01','2026-12-31',NULL,1);
    INSERT INTO components (id,goal_id,name,unit,target,weight,position,period) VALUES
      ('c1','go','Run','miles',10,50,0,'day'),('c2','go','Squat','reps',10,50,1,'day'),('d1','dgo','Run','miles',10,100,0,'day');
  `)
})
afterEach(() => {
  sqlite.close()
  vi.useRealTimers()
})

const log = (goal = 'go', componentId = 'c1') =>
  call(`/goals/${goal}/entries`, 'POST', { amounts: [{ componentId, amount: 1 }], occurredAt: Date.now(), note: null })
const fill = (n: number, insert: (i: number) => void) => Array.from({ length: n }, (_, i) => insert(i))

describe('what one account can add', () => {
  it('caps logs a day, and frees up the next day', async () => {
    fill(100, (i) => sqlite.prepare("INSERT INTO entries (id,goal_id,user_id,date,created_at) VALUES (?,'go','a','2026-12-10',?)").run(`e${i}`, Date.now()))
    expect((await log()).status).toBe(429)
    vi.setSystemTime(new Date('2026-12-11T12:01Z'))
    expect((await log()).status).toBe(201)
  })

  it('caps groups, whether created or joined', async () => {
    fill(LIMITS.groups - 2, (i) => sqlite.exec(`INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('x${i}','X','a','UTC','x${i}',1); INSERT INTO memberships (group_id,user_id,joined_at) VALUES ('x${i}','a',1);`))
    sqlite.exec("INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('bs','Bobs','b','UTC','bcode',1); INSERT INTO memberships (group_id,user_id,joined_at) VALUES ('bs','b',1);")
    expect((await call('/groups', 'POST', { name: 'One more' })).status).toBe(400)
    expect((await call('/invites/bcode', 'POST')).status).toBe(400)
    // Opening the invite of a group they are already in still works.
    expect(await (await call('/invites/code', 'POST')).json()).toEqual({ groupId: 'g' })
  })

  it('caps the members of a group', async () => {
    fill(LIMITS.groupMembers - 1, (i) => sqlite.exec(`INSERT INTO users (id,name,email,google_sub,created_at) VALUES ('m${i}','M','m${i}','m${i}',1); INSERT INTO memberships (group_id,user_id,joined_at) VALUES ('g','m${i}',1);`))
    const full = await call('/invites/code', 'POST', undefined, 'b')
    expect([full.status, await full.text()]).toEqual([400, 'This group is full. A group can have 100 members.'])
  })
})

describe('the Commissioner', () => {
  it('can only be turned on in the group with titles', async () => {
    expect((await call('/groups/g/commissioner', 'PUT', { enabled: true })).status).toBe(403)
    expect((await call('/groups/g/commissioner/personality', 'PUT', { personality: 'Hi' })).status).toBe(403)
    await configure(localD1(sqlite), 'g', true)
    expect(rows('SELECT group_id FROM commissioner_groups')).toEqual([])
    expect((await call('/groups/dg/commissioner', 'PUT', { enabled: true })).status).toBe(204)
    expect(rows('SELECT group_id FROM commissioner_groups')).toEqual([{ group_id: 'dg' }])
  })

  it('is turned off everywhere else by the migration', () => {
    sqlite.exec("INSERT INTO commissioner_groups VALUES ('g','s'),('dg','s')")
    const gate = readFileSync('migrations/' + readdirSync('migrations').find((f) => f.startsWith('0024_')), 'utf8').match(/DELETE FROM commissioner_groups[^;]+;/)![0]
    sqlite.exec(gate)
    expect(rows('SELECT group_id FROM commissioner_groups')).toEqual([{ group_id: 'dg' }])
  })
})

describe('goals', () => {
  it('earn titles when something is logged, and are only read when opened', async () => {
    sqlite.exec("INSERT INTO entries (id,goal_id,user_id,date,created_at) VALUES ('old','dgo','a','2026-12-09',1); INSERT INTO entry_amounts VALUES ('old','d1',1);")
    await call('/goals/dgo')
    expect(rows('SELECT title_id FROM group_earned_titles')).toEqual([])
    expect((await log('dgo', 'd1')).status).toBe(201)
    expect(rows('SELECT title_id FROM group_earned_titles')).toEqual([{ title_id: 'initiate' }])
  })

  it('list a log\'s amounts in the order of the goal\'s activities', async () => {
    sqlite.exec("INSERT INTO entries (id,goal_id,user_id,date,created_at) VALUES ('e','go','a','2026-12-09',1); INSERT INTO entry_amounts VALUES ('e','c2',2),('e','c1',1);")
    const goal = await (await call('/goals/go')).json()
    expect(goal.entries[0].amounts).toEqual([{ componentId: 'c1', amount: 1 }, { componentId: 'c2', amount: 2 }])
  })
})

it('answers malformed JSON with 400', async () => {
  expect((await call('/groups', 'POST', '{oops')).status).toBe(400)
})

it('keeps invite codes and IDs out of error alerts', () => {
  expect(redactedPath('/join/abcdefghjk')).toBe('/join/:code')
  expect(redactedPath('/api/invites/abcdefghjk')).toBe('/api/invites/:code')
  expect(redactedPath('/api/goals/3a65951c-6bb2-45fe-b1c8-f5042a479808/entries')).toBe('/api/goals/:id/entries')
})
