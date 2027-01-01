import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GoalResponse, GroupDetail } from '../shared/api'
import { callApi, migratedDatabase } from './harness'

let db: DatabaseSync
const setDay = (date: string) => vi.setSystemTime(new Date(`${date}T12:00:00Z`))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setDay('2026-12-10')
  db = migratedDatabase()
  db.exec(`INSERT INTO users (id, name, email, google_sub, created_at) VALUES ('a','Ana','a','a',0), ('b','Ben','b','b',0), ('c','Cy','c','c',0);
    INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g','Team','a','UTC','code',0);
    INSERT INTO memberships (group_id, user_id, joined_at, role) VALUES ('g','a',0,'admin'), ('g','b',1,'member'), ('g','c',2,'member');
    INSERT INTO goals (id, group_id, name, start_date, end_date, created_at, archived_at) VALUES ('go','g','Goal','2026-12-01','2026-12-31',0,NULL);
    INSERT INTO components (id, goal_id, name, unit, target, weight, position) VALUES ('p','go','Pushups','reps',660,100,0);`)
})
afterEach(() => {
  db.close()
  vi.useRealTimers()
})

const turn = (enabled: unknown, userId = 'a') => callApi(db, userId, '/groups/g/streaks', 'PUT', { enabled })
const streaks = async () => ((await (await callApi(db, 'a', '/goals/go/totals')).json()) as GoalResponse).streaks
const enabled = async () => ((await (await callApi(db, 'a', '/groups/g')).json()) as GroupDetail).streaksEnabled
const input = (components: object[]) => ({ name: 'Goal', startDate: '2026-12-01', endDate: '2026-12-31', removedComponentIds: [], components })
const pushups = { id: 'p', name: 'Pushups', unit: 'reps', target: 660, period: 'day', relativeTo: null, ratio: null }

it('is off at first and only admins can turn it on', async () => {
  expect(await enabled()).toBe(false)
  expect(await streaks()).toBeUndefined()
  expect((await turn(true, 'b')).status).toBe(403)
  expect((await turn('yes')).status).toBe(400)
  expect((await turn(true)).status).toBe(204)
  expect(await enabled()).toBe(true)
  // 660 left over 22 days and 3 members.
  expect(await streaks()).toEqual({ from: '2026-12-10', judgedFrom: {}, targets: { p: { day: { '2026-12-10': 10 } } } })
})

it('keeps its first day when turned on twice, and starts over after being off', async () => {
  await turn(true)
  setDay('2026-12-12')
  await turn(true)
  expect((await streaks())!.from).toBe('2026-12-10')
  await turn(false)
  expect(await streaks()).toBeUndefined()
  await turn(true)
  expect((await streaks())!.from).toBe('2026-12-12')
})

it.each([
  ['an admin removes a member', () => callApi(db, 'a', '/groups/g/members/c', 'DELETE')],
  ['a member leaves', () => callApi(db, 'c', '/groups/g/membership', 'DELETE')],
  ['the target goes up', () => callApi(db, 'a', '/goals/go', 'PUT', input([{ ...pushups, target: 6600 }]))],
])('keeps today’s target when %s', async (_, change) => {
  await turn(true)
  // Nobody has opened the app yet today.
  setDay('2026-12-11')
  expect((await change()).ok).toBe(true)
  expect((await streaks())!.targets.p.day).toEqual({ '2026-12-10': 10, '2026-12-11': 11 })
})

it('remembers when an activity was added or changed schedule', async () => {
  await turn(true)
  setDay('2026-12-12')
  await callApi(db, 'a', '/goals/go', 'PUT', input([pushups, { name: 'Run', unit: 'miles', target: 10, period: 'week', relativeTo: 0, ratio: 1 }]))
  expect(Object.values((await streaks())!.judgedFrom)).toEqual(['2026-12-12'])
  setDay('2026-12-13')
  const run = db.prepare("SELECT id FROM components WHERE name = 'Run'").get()!.id as string
  await callApi(db, 'a', '/goals/go', 'PUT', input([{ ...pushups, period: 'week' }, { id: run, name: 'Run', unit: 'miles', target: 10, period: 'week', relativeTo: 0, ratio: 1 }]))
  expect((await streaks())!.judgedFrom).toEqual({ p: '2026-12-13', [run]: '2026-12-12' })
})

it('covers new goals, and leaves past goals alone when turned off', async () => {
  await turn(true)
  const { id } = (await (await callApi(db, 'a', '/groups/g/goals', 'POST', input([{ ...pushups, id: undefined }]))).json()) as { id: string }
  const from = (goalId: string) => db.prepare('SELECT streaks_from AS day FROM goals WHERE id = ?').get(goalId)!.day
  expect([from('go'), from(id)]).toEqual(['2026-12-10', '2026-12-10'])
  await turn(false)
  expect([from('go'), from(id)]).toEqual(['2026-12-10', null])
})
