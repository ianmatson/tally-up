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
const streak = async () => ((await (await callApi(db, 'a', '/goals/go/totals')).json()) as GoalResponse).streak
const enabled = async () => ((await (await callApi(db, 'a', '/groups/g')).json()) as GroupDetail).streaksEnabled
const input = (components: object[]) => ({ name: 'Goal', startDate: '2026-12-01', endDate: '2026-12-31', removedComponentIds: [], components })
const pushups = { id: 'p', name: 'Pushups', unit: 'reps', target: 660, period: 'day', relativeTo: null, ratio: null }

it('is off at first and only admins can turn it on', async () => {
  expect(await enabled()).toBe(false)
  expect(await streak()).toBeUndefined()
  expect((await turn(true, 'b')).status).toBe(403)
  expect((await turn('yes')).status).toBe(400)
  expect((await turn(true)).status).toBe(204)
  expect(await enabled()).toBe(true)
  // 3 members over 31 days.
  expect(await streak()).toEqual({ from: '2026-12-10', shares: { '2026-12-01': 1 / 93 } })
})

it('keeps its first day when turned on twice, and starts over after being off', async () => {
  await turn(true)
  setDay('2026-12-12')
  await turn(true)
  expect((await streak())!.from).toBe('2026-12-10')
  await turn(false)
  expect(await streak()).toBeUndefined()
  await turn(true)
  expect((await streak())!.from).toBe('2026-12-12')
})

it.each([
  ['an admin removes a member', () => callApi(db, 'a', '/groups/g/members/c', 'DELETE')],
  ['a member leaves', () => callApi(db, 'c', '/groups/g/membership', 'DELETE')],
  ['the goal is renamed', () => callApi(db, 'a', '/goals/go', 'PUT', { ...input([pushups]), name: 'New' })],
])('does not raise the line when %s', async (_, change) => {
  await turn(true)
  setDay('2026-12-11')
  expect((await change()).ok).toBe(true)
  expect(await streak()).toEqual({ from: '2026-12-10', shares: { '2026-12-01': 1 / 93 } })
})

it('raises the line more slowly from the day someone joins', async () => {
  db.exec("INSERT INTO users (id, name, email, google_sub, created_at) VALUES ('d','Di','d','d',0)")
  await turn(true)
  setDay('2026-12-12')
  expect((await callApi(db, 'd', '/invites/code', 'POST')).ok).toBe(true)
  expect((await streak())!.shares).toEqual({ '2026-12-01': 1 / 93, '2026-12-12': 1 / 124 })
})

it('keeps everyone where they stood when the goal is edited', async () => {
  await turn(true)
  setDay('2026-12-12')
  // Doubling the only target halves what each rep is worth.
  await callApi(db, 'a', '/goals/go', 'PUT', input([{ ...pushups, target: 1320 }]))
  expect((await streak())!.shares).toEqual({ '2026-12-01': 1 / 186, '2026-12-13': 1 / 93 })
})

it('covers new goals, and leaves past goals alone when turned off', async () => {
  await turn(true)
  const { id } = (await (await callApi(db, 'a', '/groups/g/goals', 'POST', input([{ ...pushups, id: undefined }]))).json()) as { id: string }
  const from = (goalId: string) => db.prepare('SELECT streaks_from AS day FROM goals WHERE id = ? AND (streaks_from IS NULL) = (streak_shares IS NULL)').get(goalId)!.day
  expect([from('go'), from(id)]).toEqual(['2026-12-10', '2026-12-10'])
  await turn(false)
  expect([from('go'), from(id)]).toEqual(['2026-12-10', null])
})
