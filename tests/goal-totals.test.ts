import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry, EntryPage, GoalResponse, GoalWithEntries, GroupDetail } from '../shared/api'
import { localD1 } from '../scripts/local-d1'
import { unpackTotals } from '../src/lib/goal-totals'
import { entryImpact } from '../src/lib/impact'
import { logPreview } from '../src/lib/log-preview'
import { crewAwards } from '../src/lib/recap'
import { crewStats } from '../worker/feed'
import { goalScores } from '../worker/goal-totals'
import { handOverSql } from '../worker/membership'
import { callApi, migratedDatabase } from './harness'

let db: DatabaseSync
const minute = 60_000
const at = (time: string) => Date.parse(`${time}Z`)
const now = at('2026-12-10T12:00')

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] })
  db = migratedDatabase()
  db.exec(`INSERT INTO users (id, name, email, google_sub, created_at) VALUES ('a','Ana','a','a',0), ('b','Ben','b','b',0), ('outsider','Olu','o','o',0);
    INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g','Team','a','UTC','code',0);
    INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g','a',0), ('g','b',1);
    INSERT INTO goals (id, group_id, name, start_date, end_date, created_at) VALUES ('go','g','Goal','2026-12-01','2026-12-31',0);
    INSERT INTO components (id, goal_id, name, unit, target, weight, position) VALUES ('p','go','Pushups','reps',100,50,0), ('r','go','Run','miles',10,50,1);`)
})
afterEach(() => {
  db.close()
  vi.useRealTimers()
})

let nextId = 0
function log(userId: string, amounts: Record<string, number>, time = '2026-12-05T09:00', id = `log-${nextId++}`) {
  db.prepare("INSERT INTO entries (id, goal_id, user_id, date, occurred_at, created_at) VALUES (?, 'go', ?, ?, ?, ?)").run(id, userId, time.slice(0, 10), at(time), at(time) + nextId)
  for (const [component, amount] of Object.entries(amounts)) db.prepare('INSERT INTO entry_amounts VALUES (?, ?, ?)').run(id, component, amount)
  return id
}

async function get<T>(path: string, userId = 'a'): Promise<T> {
  const response = await callApi(db, userId, path)
  expect(response.status).toBe(200)
  return response.json() as Promise<T>
}
const totals = () => get<GoalResponse>('/goals/go/totals')
const isSaved = () => db.prepare('SELECT 1 FROM goal_totals t JOIN goals go ON go.id = t.goal_id AND go.revision = t.revision').get() !== undefined

describe('saved totals', () => {
  /** The same sums straight from the logs. */
  const fromLogs = () =>
    db.prepare(`SELECT e.user_id || ' ' || a.component_id || ' ' || e.date AS day, SUM(a.amount) AS amount FROM entries e JOIN entry_amounts a ON a.entry_id = e.id
      JOIN goals go ON go.id = e.goal_id WHERE e.date BETWEEN go.start_date AND go.end_date GROUP BY day ORDER BY day`).all().map((row) => [row.day, row.amount])
  async function served() {
    const goal = await totals()
    return unpackTotals(goal.startDate, goal.totals).map((d) => [`${d.userId} ${d.componentId} ${d.date}`, d.amount]).sort(([a], [b]) => (a < b ? -1 : 1))
  }
  const goalInput = { name: 'Goal', startDate: '2026-12-01', endDate: '2026-12-31', removedComponentIds: [] as string[], components: [
    { id: 'p', name: 'Pushups', unit: 'reps', target: 100, weight: 50, relativeTo: null, ratio: null },
    { id: 'r', name: 'Run', unit: 'miles', target: 10, weight: 50, relativeTo: null, ratio: null },
  ] }
  const input = (amounts: Record<string, number>, time = '2026-12-09T09:00') => ({ amounts: Object.entries(amounts).map(([componentId, amount]) => ({ componentId, amount })), occurredAt: at(time), note: null })

  beforeEach(() => {
    log('a', { p: 30, r: 2 }, '2026-12-02T09:00', 'mine')
    log('b', { p: 10 }, '2026-12-03T09:00', 'theirs')
  })

  it('are saved on the first read and used by the next', async () => {
    expect(isSaved()).toBe(false)
    const fresh = await totals()
    expect(isSaved()).toBe(true)
    // Proof the second read takes the saved copy: it has something the logs do not.
    db.prepare("UPDATE goal_totals SET totals = json_set(totals, '$.logCounts.a', 99)").run()
    const saved = await totals()
    expect(saved).toEqual({ ...fresh, logCounts: { a: 99, b: 1 } })
  })

  it.each<[string, () => unknown]>([
    ['adding a log', () => callApi(db, 'a', '/goals/go/entries', 'POST', input({ p: 5 }))],
    ['changing an amount', () => callApi(db, 'a', '/entries/mine', 'PUT', input({ p: 31, r: 2 }, '2026-12-02T09:00'))],
    ['moving a log to another day', () => callApi(db, 'a', '/entries/mine', 'PUT', input({ p: 30, r: 2 }))],
    ['deleting a log', () => callApi(db, 'a', '/entries/mine', 'DELETE')],
    ['changing the dates', () => callApi(db, 'a', '/goals/go', 'PUT', { ...goalInput, startDate: '2026-12-03' })],
    ['removing an activity', () => callApi(db, 'a', '/goals/go', 'PUT', { ...goalInput, components: goalInput.components.slice(0, 1), removedComponentIds: ['r'] })],
    ['removing a member', () => callApi(db, 'a', '/groups/g/members/b', 'DELETE')],
    ['a member leaving', () => callApi(db, 'b', '/groups/g/membership', 'DELETE')],
    // The logs go by cascade here, which no code in the Worker sees.
    ['a member deleting their account', () => {
      for (const sql of handOverSql('account')) db.prepare(sql).run(...(sql.includes('?1') ? ['b'] : []))
      db.prepare("DELETE FROM users WHERE id = 'b'").run()
    }],
  ])('follow %s', async (_, write) => {
    const before = await served()
    expect(before).toEqual(fromLogs())
    const response = await write()
    if (response instanceof Response) expect(response.ok).toBe(true)
    const after = await served()
    expect(after).toEqual(fromLogs())
    expect(after).not.toEqual(before)
  })

  it.each([
    "INSERT INTO entry_amounts VALUES ('theirs', 'r', 1)",
    "UPDATE entry_amounts SET amount = 11 WHERE entry_id = 'theirs'",
    "DELETE FROM entry_amounts WHERE entry_id = 'theirs'",
    "UPDATE entries SET user_id = 'a' WHERE id = 'theirs'",
    "UPDATE entries SET date = '2026-12-04' WHERE id = 'theirs'",
    "UPDATE entries SET occurred_at = 1 WHERE id = 'theirs'",
    "DELETE FROM entries WHERE id = 'theirs'",
    // Even an activity nobody has logged changes the share of the goal every other one is worth.
    "INSERT INTO components (id, goal_id, name, unit, target, weight, position) VALUES ('s', 'go', 'Squats', 'reps', 10, 50, 2)",
    "UPDATE components SET weight = 60 WHERE id = 'p'",
    "DELETE FROM components WHERE id = 'unused'",
    "UPDATE goals SET start_date = '2026-12-02'",
    "UPDATE goals SET end_date = '2026-12-30'",
  ])('are out of date after %s', async (write) => {
    db.exec("INSERT INTO components (id, goal_id, name, unit, target, weight, position) VALUES ('unused', 'go', 'Plank', 'minutes', 10, 50, 3)")
    await totals()
    expect(isSaved()).toBe(true)
    db.exec(write)
    expect(isSaved()).toBe(false)
  })

  it('follow a new target, which changes what counts but not what was logged', async () => {
    expect((await totals()).reachedOn).toEqual({})
    await callApi(db, 'a', '/goals/go', 'PUT', { ...goalInput, components: [{ ...goalInput.components[0], target: 35 }, goalInput.components[1]] })
    expect(await totals()).toMatchObject({ reachedOn: { p: '2026-12-03' }, cutShort: { theirs: { p: 5 } } })
  })

  it('are left alone by comments, reactions and a new name', async () => {
    await totals()
    await callApi(db, 'b', '/entries/mine/reactions/🔥', 'PUT')
    await callApi(db, 'b', '/entries/mine/comments', 'POST', { body: 'Nice' })
    db.exec("UPDATE goals SET name = 'Renamed'; UPDATE entries SET note = 'Felt good'")
    expect(isSaved()).toBe(true)
    expect((await totals()).name).toBe('Renamed')
  })

  it('are not saved when a log arrives while they are being added up', async () => {
    const real = localD1(db)
    let writes = 0
    const racing = { ...real, batch: async (statements: D1PreparedStatement[]) => {
      const results = await real.batch(statements)
      // Only the read that adds up the logs has three statements.
      if (statements.length === 3 && !writes++) log('b', { p: 7 }, '2026-12-04T09:00')
      return results
    } } as D1Database
    const saves: Promise<unknown>[] = []
    await goalScores(racing, ['go'], (work) => saves.push(work))
    await Promise.all(saves)
    expect(writes).toBe(1)
    expect(isSaved()).toBe(false)
    expect(await served()).toEqual(fromLogs())
  })

  it('are ignored when older code saved them', async () => {
    const fresh = await totals()
    db.exec("UPDATE goal_totals SET version = 0, totals = '{}'")
    expect(await totals()).toEqual(fresh)
  })

  it('go with the goal', async () => {
    await totals()
    db.exec("DELETE FROM groups WHERE id = 'g'")
    expect(db.prepare('SELECT COUNT(*) AS n FROM goal_totals').get()?.n).toBe(0)
  })

  it('tell the log form what the viewer logged last', async () => {
    // Dated before the viewer's other log, but saved after it.
    db.prepare('UPDATE entries SET created_at = ? WHERE id = ?').run(now, log('a', { r: 1 }, '2026-12-01T09:00'))
    expect((await totals()).lastLogged).toEqual(['r'])
    expect((await get<GoalResponse>('/goals/go/totals', 'b')).lastLogged).toEqual(['p'])
  })
})

describe('the feed', () => {
  async function pages(query = '') {
    const all: EntryPage[] = []
    for (let next: string | null = ''; next !== null; next = all.at(-1)!.next) {
      const params = new URLSearchParams({ ...(query && { member: query }), ...(next && { before: next }) })
      all.push(await get<EntryPage>(`/goals/go/entries?${params}`))
    }
    return all
  }

  it('loads every log once, newest first, however many share a time', async () => {
    for (let i = 0; i < 75; i++) log(i % 3 ? 'a' : 'b', { p: 1 }, `2026-12-0${1 + (i % 3)}T09:00`)
    const loaded = await pages()
    expect(loaded.map((page) => page.entries.length)).toEqual([30, 30, 15])
    const entries = loaded.flatMap((page) => page.entries)
    expect(new Set(entries.map((e) => e.id)).size).toBe(75)
    const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.occurredAt - a.occurredAt || b.createdAt - a.createdAt)
    expect(entries.map((e) => e.id)).toEqual(sorted.map((e) => e.id))
  })

  it('has no next page when the last one is exactly full', async () => {
    for (let i = 0; i < 30; i++) log('a', { p: 1 })
    expect((await pages()).map((page) => page.entries.length)).toEqual([30])
  })

  it('neither repeats nor skips a log when others come and go between pages', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => log('a', { p: 1 }, `2026-12-05T${String(8 + Math.floor(i / 10)).padStart(2, '0')}:${10 + (i % 10)}`))
    const first = await get<EntryPage>('/goals/go/entries')
    log('b', { p: 1 }, '2026-12-09T09:00')
    db.prepare('DELETE FROM entries WHERE id = ?').run(first.entries[29].id)
    const second = await get<EntryPage>(`/goals/go/entries?before=${encodeURIComponent(first.next!)}`)
    expect([...first.entries, ...second.entries].map((e) => e.id)).toEqual(ids.toReversed())
  })

  it('can show one member', async () => {
    for (let i = 0; i < 70; i++) log(i % 2 ? 'a' : 'b', { p: 1 })
    const loaded = await pages('b')
    expect(loaded.map((page) => page.entries.length)).toEqual([30, 5])
    expect(new Set(loaded.flatMap((page) => page.entries.map((e) => e.userId)))).toEqual(new Set(['b']))
  })

  it('carries activities in goal order, reactions, comments and photos', async () => {
    const id = log('a', { r: 2, p: 5 })
    db.exec(`INSERT INTO reactions (entry_id, user_id, emoji, created_at) VALUES ('${id}','b','🔥',1);
      INSERT INTO comments (id, entry_id, user_id, body, created_at) VALUES ('c1','${id}','b','Nice',1);
      INSERT INTO photos (key, entry_id, created_at) VALUES ('photo','${id}',1);`)
    const [page] = await pages()
    expect(page.entries).toMatchObject([{
      id, userId: 'a', date: '2026-12-05', amounts: [{ componentId: 'p', amount: 5 }, { componentId: 'r', amount: 2 }],
      reactions: [{ emoji: '🔥', userIds: ['b'] }], comments: [{ id: 'c1', body: 'Nice' }], photoUrl: '/api/photos/photo',
    }])
    const { earlier, ...alone } = await get<Entry>(`/goals/go/entries/${id}`)
    expect(alone).toEqual(page.entries[0])
    expect(earlier).toEqual({})
    // Apps left open since before the feed came in pages still get everything at once.
    expect((await get<GoalWithEntries>('/goals/go')).entries).toEqual(page.entries)
  })

  it('turns down a page that is not one it gave out', async () => {
    for (const before of ['nonsense', '2026-12-05~1~1', "2026-12-05~1~1~x' OR 1=1"]) {
      expect((await callApi(db, 'a', `/goals/go/entries?before=${encodeURIComponent(before)}`)).status).toBe(400)
    }
  })
})

it('keeps a goal from anyone outside its group', async () => {
  const id = log('a', { p: 1 })
  db.exec(`INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('g2','Other','outsider','UTC','code2',0);
    INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g2','outsider',0);
    INSERT INTO goals (id, group_id, name, start_date, end_date, created_at) VALUES ('go2','g2','Goal','2026-12-01','2026-12-31',0);`)
  for (const path of ['/goals/go', '/goals/go/totals', '/goals/go/entries', '/goals/go/entries?member=a', `/goals/go/entries/${id}`, `/goals/go2/entries/${id}`]) {
    expect([path, (await callApi(db, 'outsider', path)).status]).toEqual([path, 404])
  }
  expect((await callApi(db, 'a', '/goals/missing/totals')).status).toBe(404)
})

describe('what a log is worth', () => {
  const group: GroupDetail = { id: 'g', name: 'Team', timezone: 'UTC', isAdmin: true, inviteCode: null, goals: [], members: ['a', 'b'].map((id) => ({ id, name: id, avatarUrl: null, joinedAt: 0, isAdmin: false })) }
  async function loadGoal() {
    const goal = await totals()
    return { ...goal, totals: unpackTotals(goal.startDate, goal.totals) }
  }
  const worth = async (id: string) => entryImpact(await loadGoal(), await get<Entry>(`/goals/go/entries/${id}`))!.contribution

  // 100 pushups are half the goal, so a counted pushup is worth 0.005.
  it.each([
    ['fits', 40, 40],
    ['fills the target', 60, 60],
    ['passes the target', 80, 60],
  ])('is previewed as what saving an edit then earns when it %s', async (_, amount, counted) => {
    log('b', { p: 30 }, '2026-12-05T08:00')
    const mine = log('a', { p: 20 }, '2026-12-05T09:00')
    // Later that day, so the edit takes room from this one and not the other way around.
    log('b', { p: 50 }, '2026-12-05T10:00')
    log('b', { p: 10 }, '2026-12-04T10:00')
    const editing = await get<Entry>(`/goals/go/entries/${mine}`)
    expect(editing.earlier).toEqual({ p: 30 })
    const preview = logPreview(group, await loadGoal(), 'a', new Date(now), [{ componentId: 'p', amount }], editing)
    expect(preview.get('p')?.counted).toBe(counted)
    await callApi(db, 'a', `/entries/${mine}`, 'PUT', { amounts: [{ componentId: 'p', amount }], occurredAt: at('2026-12-05T09:00'), note: null })
    expect(await worth(mine)).toBeCloseTo(counted * 0.005)
  })

  it('is previewed as what a new log then earns', async () => {
    log('b', { p: 70 }, '2026-12-10T08:00')
    const preview = logPreview(group, await loadGoal(), 'a', new Date(now), [{ componentId: 'p', amount: 45 }], null)
    expect(preview.get('p')?.counted).toBe(30)
    const response = await callApi(db, 'a', '/goals/go/entries', 'POST', { amounts: [{ componentId: 'p', amount: 45 }], occurredAt: now - minute, note: null })
    expect(await worth(((await response.json()) as { id: string }).id)).toBeCloseTo(0.15)
  })
})

describe('crew awards', () => {
  it('count distinct posts, emoji, fans and photo days, without self-interactions, the Commissioner or logs outside the goal', async () => {
    db.exec("INSERT INTO users (id, name, email, google_sub, created_at) VALUES ('c','Cy','c','c',0), ('d','Dee','d','d',0)")
    const post = (id: string, userId: string, date: string, { photo = false, comments = [] as (string | null)[], reactions = {} as Record<string, string[]> } = {}) => {
      log(userId, { p: 1 }, `${date}T09:00`, id)
      if (photo) db.prepare('INSERT INTO photos (key, entry_id, created_at) VALUES (?, ?, 0)').run(`photo-${id}`, id)
      comments.forEach((author, i) => db.prepare("INSERT INTO comments (id, entry_id, user_id, body, created_at) VALUES (?, ?, ?, 'Nice', 0)").run(`${id}-${i}`, id, author))
      for (const [emoji, userIds] of Object.entries(reactions)) for (const by of userIds) db.prepare('INSERT INTO reactions (entry_id, user_id, emoji, created_at) VALUES (?, ?, ?, 0)').run(id, by, emoji)
    }
    post('a1', 'a', '2026-12-03', { photo: true, comments: ['b', 'b', 'a', null, 'c'], reactions: { '💪': ['a', 'b', 'c'], '🔥': ['b'], '🎉': ['b'] } })
    post('a2', 'a', '2026-12-03', { photo: true, comments: ['b', 'c'], reactions: { '💪': ['c'] } })
    post('a3', 'a', '2026-12-04', { photo: true })
    post('b1', 'b', '2026-12-05', { photo: true, reactions: { '🔥': ['c'] } })
    post('outside', 'c', '2026-11-30', { photo: true, comments: ['d'], reactions: { '👀': ['d'] } })
    const awards = [
      { name: 'The Chatterbox', ids: ['b', 'c'], reason: 'Commented on 2 different teammate posts' },
      { name: 'The Emoji Spammer', ids: ['b'], reason: 'Reacted with 3 different emojis' },
      { name: 'The Hype Man', ids: ['c'], reason: 'Reacted to 3 different teammate posts' },
      { name: 'The Fan Favorite', ids: ['a'], reason: 'Got reactions from 2 different teammates' },
      { name: 'The Paparazzi', ids: ['a'], reason: 'Posted workout photos on 2 different days' },
    ]
    expect(crewAwards(await crewStats(localD1(db), 'go'))).toEqual(awards)
    // They come with the goal once it is over, and not before.
    expect((await totals()).crew).toBeUndefined()
    vi.setSystemTime(at('2027-01-01T12:00'))
    expect(crewAwards((await totals()).crew!)).toEqual(awards)
  })

  it('skip awards without activity', async () => {
    log('a', { p: 1 })
    expect(crewAwards(await crewStats(localD1(db), 'go'))).toEqual([])
  })
})
