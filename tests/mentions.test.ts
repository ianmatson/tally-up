import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { Hono } from 'hono'
import { memberHandles, memberMentions, mentionsCommissioner } from '../shared/social'
import { fakeLive } from './harness'
import { localD1 } from '../scripts/local-d1'
import type { AppEnv } from '../worker/auth'
import { api } from '../worker/api'

// Exercise the real notification preferences and recipient queries without contacting a push service.
vi.mock('@pushforge/builder', () => ({
  buildPushHTTPRequest: ({ subscription, message }: { subscription: { endpoint: string }; message: { payload: unknown } }) =>
    ({ endpoint: subscription.endpoint, body: JSON.stringify(message.payload) }),
}))

describe('group handles', () => {
  it('disambiguates duplicates consistently and protects natural names and bot aliases', () => {
    const members = ['Sam One', 'Sam Two', 'Sam Taylor', 'SamT', 'Commish', 'COMMISSIONER', '💪', 'Sam']
      .map((name, i) => ({ id: String(i), name }))
    const handles = memberHandles(members)
    expect(memberHandles(members.toReversed())).toEqual(handles)
    expect(handles.get('0')).toBe('@SamO')
    expect(handles.get('3')).toBe('@SamT')
    expect(new Set([...handles.values()].map(tag => tag.toLowerCase())).size).toBe(members.length)
    expect(memberMentions('@Sam @commish @Commissioner', members)).toEqual([])
    for (const [id, handle] of handles) {
      expect(mentionsCommissioner(handle)).toBe(false)
      expect(memberMentions(handle, members)).toEqual([{ userId: id, start: 0, end: handle.length }])
    }
  })

  it('matches standalone tags with Unicode, punctuation and JS offsets', () => {
    const members = [{ id: 'a', name: 'Zoë A' }, { id: 'b', name: '姚明' }]
    const text = '🔥@ZOE\u0308, (@姚明)! @Zoë\nfoo@Zoë.test @@Zoë @Zoë9 @Zoë_ @Zoë@x'
    expect(memberMentions(text, members).map(m => [m.userId, text.slice(m.start, m.end)]))
      .toEqual([['a', '@ZOE\u0308'], ['b', '@姚明'], ['a', '@Zoë']])
  })
})

describe('tagging people in comments', () => {
  let db: DatabaseSync
  const app = new Hono<AppEnv>()
  app.use(async (c, next) => {
    c.set('user', { id: 'a', name: 'Alice', email: 'alice@example.org', avatarUrl: null })
    await next()
  })
  app.route('/', api)
  const path = '/entries/entry/comments'
  const push = vi.fn(async (_endpoint: string, _options: RequestInit) => new Response(null, { status: 201 }))
  async function request(url: string, init?: RequestInit) {
    const work: Promise<unknown>[] = []
    const response = await app.request(url, init, {
      DB: localD1(db), LIVE: fakeLive().LIVE, WRITE_RATE_LIMITER: { limit: () => ({ success: true }) },
    }, { waitUntil: p => work.push(p) } as ExecutionContext)
    await Promise.all(work)
    return response
  }
  async function post(body: string) {
    const response = await request(path, { method: 'POST', body: JSON.stringify({ body, mentions: [{ userId: 'x', start: 0, end: 2 }] }) })
    expect(response.status).toBe(201)
    return response.json()
  }
  const deliveries = () => push.mock.calls.map(([id, options]) => ({ id, ...JSON.parse(String(options.body)) }))

  beforeEach(() => {
    vi.stubGlobal('fetch', push.mockClear())
    db = new DatabaseSync(':memory:')
    for (const file of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + file, 'utf8'))
    db.exec(`
      INSERT INTO users (id, name, email, google_sub, created_at) VALUES
        ('a','Alice','a','a',1), ('b','Bob','b','b',1), ('c','Cara','c','c',1),
        ('d','Dan','d','d',1), ('e','Eve','e','e',1), ('x','Xena','x','x',1);
      INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES ('group','Team','a','UTC','abc',1), ('other','Other','x','UTC','xyz',1);
      INSERT INTO memberships (group_id,user_id,joined_at,role)
        SELECT CASE WHEN id='x' THEN 'other' ELSE 'group' END,id,1,'member' FROM users;
      INSERT INTO goals (id, group_id, name, start_date, end_date, archived_at, created_at) VALUES ('goal','group','Goal','2026-12-01','2026-12-31',NULL,1);
      INSERT INTO components (id,goal_id,name,unit,target,weight,position,period)
        VALUES ('run','goal','Running','miles',10,100,0,'day');
      INSERT INTO entries (id,goal_id,user_id,date,occurred_at,created_at) VALUES ('entry','goal','b','2026-12-02',1,1);
      INSERT INTO entry_amounts VALUES ('entry','run',1);
      INSERT INTO comments (id,entry_id,user_id,body,created_at) VALUES ('old','entry','c','Hi',1);
      INSERT INTO push_subscriptions SELECT id,id,'key','auth',1 FROM users;
      INSERT INTO notification_settings (user_id, comments) SELECT id, id!='e' FROM users;
    `)
  })
  afterEach(() => {
    db.close()
    vi.unstubAllGlobals()
  })

  it('notifies a newcomer, owner and existing commenter once each, excluding self, muted and outside users', async () => {
    const body = '@Bob, @cara, @DAN @Dan @Eve @Alice @Xena @commish'
    const comment = await post('  ' + body + '  ')
    expect(comment.body).toBe(body)
    expect(comment.mentions.map((m: {userId: string}) => m.userId)).toEqual(['b','c','d','d','e','a'])
    expect(comment.commissionerStatus).toBeUndefined()
    expect(deliveries().map(m => m.id).sort()).toEqual(['b','c','d'])
    for (const payload of deliveries()) expect(payload).toMatchObject({
      title: 'Alice mentioned you in a comment', body, url: '/g/group?goal=goal&entry=entry',
    })
    expect((await (await request(path)).json())[1]).toEqual(comment)
    expect((await (await request('/goals/goal')).json()).entries[0].comments[1]).toEqual(comment)
  })

  it('keeps regular delivery and starts no AI work when only a member is tagged', async () => {
    db.exec("INSERT INTO commissioner_groups VALUES ('group','session')")
    const comment = await post('@Dan, nice')
    expect(comment.commissionerStatus).toBeUndefined()
    expect(deliveries().map(m => [m.id,m.title]).sort()).toEqual([
      ['b','Alice commented on your 1 mile running'],
      ['c',"Alice commented on Bob's 1 mile running"],
      ['d','Alice mentioned you in a comment'],
    ])
    expect(db.prepare('SELECT * FROM commissioner_replies').all()).toEqual([])
  })

  it('retains the original target on rename and drops the association on departure or deletion', async () => {
    const original = await post('@Dan @Bob')
    db.exec("UPDATE users SET name='Drew' WHERE id='d'; UPDATE users SET name='Dan' WHERE id='c'")
    expect((await (await request(path)).json())[1]).toEqual(original)
    db.exec("DELETE FROM memberships WHERE user_id='d'")
    expect((await (await request(path)).json())[1]).toEqual({ ...original, mentions: original.mentions.slice(1) })
    expect((await request('/comments/' + original.id, { method: 'DELETE' })).status).toBe(204)
    expect(db.prepare('SELECT * FROM comment_mentions').all()).toEqual([])
  })

  it('supports member and Commissioner tags together without notifying members again for AI replies', async () => {
    db.exec("INSERT INTO commissioner_groups VALUES ('group','session')")
    const comment = await post('@commish did @Dan win?')
    expect(comment.mentions).toEqual([{ userId: 'd', start: 13, end: 17 }])
    expect(comment.commissionerStatus).toBe('pending')
    const thread = await (await request(path)).json()
    expect(thread[2]).toMatchObject({ userId: null, replyTo: comment.id })
    expect(deliveries().map(m => m.id).sort()).toEqual(['b','c','d'])
  })

  describe('in a log\'s note', () => {
    const occurredAt = Date.UTC(2026, 11, 10, 12)
    const log = (note: string | null, url = '/goals/goal/entries', method = 'POST') =>
      request(url, { method, body: JSON.stringify({ amounts: [{ componentId: 'run', amount: 2 }], occurredAt, note }) })
    const saved = async (id: string) => (await (await request('/goals/goal')).json()).entries.find((e: { id: string }) => e.id === id)

    it('saves the tags and tells each tagged member once, in place of the group-activity notice', async () => {
      const response = await log('with @Bob and @bob, not @Xena or @Alice')
      expect(response.status).toBe(201)
      const { id } = await response.json()

      expect((await saved(id)).noteMentions).toEqual([{ userId: 'b', start: 5, end: 9 }, { userId: 'b', start: 14, end: 18 }, { userId: 'a', start: 33, end: 39 }])
      expect(deliveries().map(m => [m.id, m.title]).sort()).toEqual([
        ['b', 'Alice mentioned you in a log'],
        ['c', 'Alice logged 2 miles running'],
        ['d', 'Alice logged 2 miles running'],
        ['e', 'Alice logged 2 miles running'],
      ])
    })

    it('leaves untagged notes alone', async () => {
      const { id } = await (await log('felt strong')).json()
      expect(await saved(id)).not.toHaveProperty('noteMentions')
      expect(db.prepare('SELECT * FROM entry_mentions').all()).toEqual([])
    })

    it('replaces the tags on edit and tells only the newly tagged', async () => {
      const { id } = await (await log('with @Bob')).json()
      push.mockClear()

      expect((await log('with @Bob and @Cara', '/entries/' + id, 'PUT')).status).toBe(204)
      expect((await saved(id)).noteMentions.map((m: { userId: string }) => m.userId)).toEqual(['b', 'c'])
      expect(deliveries().map(m => [m.id, m.title])).toEqual([['c', 'Alice mentioned you in a log']])

      expect((await log(null, '/entries/' + id, 'PUT')).status).toBe(204)
      expect(db.prepare('SELECT * FROM entry_mentions').all()).toEqual([])
    })

    it('gets one Commissioner comment in the thread when the note tags it', async () => {
      db.exec("INSERT INTO commissioner_groups VALUES ('group','session')")
      const { id } = await (await log('@commish how did I do, @Bob?')).json()

      const entry = await saved(id)
      expect(entry).not.toHaveProperty('commissionerStatus')
      expect(entry.noteMentions.map((m: { userId: string }) => m.userId)).toEqual(['b'])
      expect(entry.comments).toMatchObject([{ userId: null }])
      expect(entry.comments[0]).not.toHaveProperty('replyTo')
      // It is a row in comments like any other, written by nobody.
      expect(db.prepare('SELECT entry_id, user_id, reply_to FROM comments WHERE id = ?').get(entry.comments[0].id))
        .toEqual({ entry_id: id, user_id: null, reply_to: null })
      expect(await (await request('/entries/' + id + '/comments')).json()).toEqual(entry.comments)

      // Saving the note again does not ask twice.
      expect((await log('@commish how did I do, @Bob? Well?', '/entries/' + id, 'PUT')).status).toBe(204)
      expect((await saved(id)).comments).toEqual(entry.comments)
      expect(db.prepare('SELECT count(*) AS n FROM commissioner_replies').get()).toEqual({ n: 1 })

      // An admin can delete it like any other comment, and deleting the log takes it along.
      db.exec("UPDATE memberships SET role='admin' WHERE user_id='a'")
      expect((await request('/comments/' + entry.comments[0].id, { method: 'DELETE' })).status).toBe(204)
      expect((await saved(id)).comments).toEqual([])
      expect(db.prepare('SELECT count(*) AS n FROM commissioner_replies').get()).toEqual({ n: 0 })
    })

    it('reports a reply that is on its way or failed, and stays quiet when the Commissioner is off', async () => {
      const off = await (await log('@commish hello')).json()
      expect(db.prepare('SELECT count(*) AS n FROM commissioner_replies').get()).toEqual({ n: 0 })
      expect(await saved(off.id)).not.toHaveProperty('commissionerStatus')

      db.exec("INSERT INTO commissioner_groups VALUES ('group','session')")
      db.exec(`INSERT INTO commissioner_replies (id,entry_id,group_id,goal_id,session,status,created_at)
        VALUES ('waiting','${off.id}','group','goal','session','pending',${Date.now()})`)
      expect((await saved(off.id)).commissionerStatus).toBe('pending')
      db.exec("UPDATE commissioner_replies SET status='limited'")
      expect((await saved(off.id)).commissionerStatus).toBe('limited')
    })

    it('drops a tag when the member leaves or the log is deleted', async () => {
      const { id } = await (await log('@Dan @Bob')).json()
      db.exec("DELETE FROM memberships WHERE user_id='d'")
      expect((await saved(id)).noteMentions.map((m: { userId: string }) => m.userId)).toEqual(['b'])
      expect((await request('/entries/' + id, { method: 'DELETE' })).status).toBe(204)
      expect(db.prepare('SELECT * FROM entry_mentions').all()).toEqual([])
    })
  })
})
