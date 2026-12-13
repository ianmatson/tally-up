import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { localD1 } from '../scripts/local-d1'
import { mentionsCommissioner } from '../shared/social'
import { answerMention, configure, startMention } from '../worker/commissioner'
import { cloudflareModel, investigate, type Model, type Turn } from '../worker/commissioner/agent'
import { BudgetExceeded, LIMITS, reserve, settle } from '../worker/commissioner/budget'
import { COMMENTS_SQL, threads, type CommentRow } from '../worker/comments'
import { investigation } from '../worker/commissioner/tools'
import { parseDraft } from '../worker/commissioner/prompt'

let sqlite: DatabaseSync
let db: D1Database
const scope = { actor: 'u1', groupId: 'team', goalId: 'current', timezone: 'America/Chicago', session: 's1' }
const mention = { entryId: 'late', message: '@commish recount!' }
const now = new Date('2026-12-13T12:00Z')
const draft = { reply: 'Denied.', goalNote: 'Appeal filed', groupNote: 'Friendly rivalry' }
const audition = { takes: [draft.reply], pick: 1, goalNote: draft.goalNote, groupNote: draft.groupNote }
const usage = { input_tokens: 100, output_tokens: 30 }
const final: Turn = { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(audition) }] }], usage }
const ask: Turn = { status: 'completed', output: [{ type: 'function_call', call_id: 'c1', name: 'get_goal_progress', arguments: '{}' }], usage }
const getThread = () => threads(sqlite.prepare(COMMENTS_SQL).all() as CommentRow[]).get('late')
const run = async () => (await startMention(db, 'tag', scope))!
const ctx = () => investigation(db, scope, now)
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:')
  db = localD1(sqlite)
  for (const file of readdirSync('migrations').sort()) sqlite.exec(readFileSync('migrations/' + file, 'utf8'))
  sqlite.exec(`
    INSERT INTO users (id,name,email,google_sub,created_at) VALUES
      ('u1','Sam One','secret1@example.com','1',1),('u2','Sam Two','secret2@example.com','2',1),('u3','Private','x','3',1);
    INSERT INTO groups VALUES ('team','Friends','u1','America/Chicago','secretInvite',1),('outside','Private','u3','UTC','invite',1);
    INSERT INTO memberships (group_id,user_id,joined_at,role) VALUES ('team','u1',1,'admin'),('team','u2',2,'member'),('outside','u3',0,'admin');
    INSERT INTO commissioner_groups VALUES ('team','s1');
    INSERT INTO goals VALUES ('current','team','New','2026-12-01','2026-12-31',NULL,2);
  `)
  sqlite.exec(`
    INSERT INTO goals VALUES ('old','team','Old','2026-11-01','2026-11-30',1,1),
      ('private','outside','Private','2026-12-01','2026-12-31',NULL,2);
    INSERT INTO components (id,goal_id,name,unit,target,weight,position,period) VALUES
      ('c','current','Running','miles',10,100,0,'week'), ('p','private','Private','minutes',10,100,0,'day');
    INSERT INTO entries (id,goal_id,user_id,date,note,occurred_at,created_at) VALUES
      ('early','current','u1','2026-12-02','secret note',1796257200000,1796257200000),
      ('late','current','u2','2026-12-03','secret note',1796335200000,1796335200000),
      ('other','private','u3','2026-12-03',NULL,1,1);
    INSERT INTO entry_amounts VALUES ('early','c',10),('late','c',4),('other','p',9);
    INSERT INTO comments VALUES ('tag','late','u1','@commish recount!',1),('away','other','u3','Private recount',2);
    INSERT INTO reactions VALUES ('late','u1','😂',1);
  `)
})
afterEach(() => sqlite.close())

describe('Commissioner evidence', () => {
  it('accepts an explicit tag and ignores partial handles and emails', () => {
    for (const tag of ['@commish', 'hey, @COMMISSIONER!', '🔥@Commish?']) expect(mentionsCommissioner(tag)).toBe(true)
    for (const tag of ['@commish2', '@Commissioners', 'x@commish', 'hello', '@@commish']) expect(mentionsCommissioner(tag)).toBe(false)
  })
  it('distinguishes logged from credited, isolates groups and never sends notes or account IDs', async () => {
    const tools = await ctx()
    const context = await tools.context(mention.entryId, mention.message)
    expect(context.members).toEqual(['m1 Sam O', 'm2 Sam T'])
    expect(context.entry).toMatchObject({ creditedGoalPercent: 0, logged: [['Running', 4, 'miles']] })
    expect(context.groupTotals).toEqual([
      { activity: 'Running', unit: 'miles', groupLogged: 14, groupTarget: 10 },
    ])
    expect(context.pace).toMatchObject({ phase: 'active', groupPercent: 100, daysLeft: 19 })
    expect(context.standings).toEqual({ totalMembers: 2, columns: ['member','rank','creditedGoalPercent','Running logged'],
      rows: [['m1', 1, 100, 10], ['m2', 2, 0, 4]] })
    expect(context.thread.reactions).toEqual([{ author: 'm1', emoji: '😂' }])
    const answers = await Promise.all([
      tools.query('get_entries', {}), tools.query('search_comments', { query: 'recount' }),
      tools.query('list_goals', {}), tools.query('get_thread', { entry: 'e0' }),
    ])
    expect(JSON.stringify([context, ...answers])).not.toMatch(/secret|Private|u1|u2|@example|other/)
    expect(await tools.query('get_entries', { goal: 'private' })).toHaveProperty('error')
    expect(await tools.query('get_thread', { entry: 'other' })).toHaveProperty('error')
    expect(await tools.query('search_comments', { query: '%', groupId: 'outside' })).toHaveProperty('error')
    expect(await tools.query('run_sql', { sql: 'SELECT 1' })).toHaveProperty('error')
    expect(await tools.query('get_goal_progress', { goal: 'g1' })).toMatchObject({ percent: 0, phase: 'finished' })
    expect(await tools.query('get_leaderboard', {})).toMatchObject({ rows: [{ member: 'm1', goalPercent: 100, goalCrowns: 8 }, { member: 'm2', goalPercent: 0 }] })
    expect(await tools.query('get_crown_history', { activity: 'Running' })).toMatchObject({ rows: [{ winner: 'm1', crowns: 7 }] })
  })
  it('compares shared closed days including ties, upsets and late activity', async () => {
    sqlite.exec(`
      UPDATE components SET target=100 WHERE id='c';
      INSERT INTO entries (id,goal_id,user_id,date,occurred_at,created_at) VALUES
        ('r1','current','u2','2026-12-02',1796277540000,1796277540000),
        ('r2','current','u1','2026-12-03',1796335200000,1796335200000),
        ('a','current','u1','2026-12-04',1796400000000,1796400000000),
        ('b','current','u2','2026-12-04',1796400000000,1796400000000),
        ('today1','current','u1','2026-12-13',1797163200000,1797163200000),
        ('today2','current','u2','2026-12-13',1797163200000,1797163200000);
      INSERT INTO entry_amounts VALUES ('r1','c',8),('r2','c',3),('a','c',5),('b','c',5),('today1','c',6),('today2','c',2);
    `)
    const { query } = await ctx()
    const pair = { member: 'm1', other: 'm2' }
    const closest = { winner: 'm2', date: '2026-12-03', marginGoalPoints: 1 }
    expect(await query('get_rivalry', pair)).toEqual({
      sharedDays: 3, wins: { m1: 1, m2: 1 }, ties: 1, closest, lastWinByCurrentlyLowerRanked: closest,
    })
    expect(await query('get_rivalry', { ...pair, from: '2026-12-04' })).toMatchObject({ sharedDays: 1, closest: null })
    for (const other of ['m1','m3','']) expect(await query('get_rivalry', { ...pair, other })).toHaveProperty('error')
    expect(await query('get_patterns', { member: 'm2' })).toMatchObject({
      lastTenMinutesBeforeMidnight: { entries: 1, wholeEntryGoalPoints: 8, busiestDates: [{ value: '2026-12-02', entries: 1 }] },
    })
  })
  it('returns compact daily aggregates, validates filters and pages exact logs without losing rows', async () => {
    for (let i = 0; i < 30; i++) {
      sqlite.prepare("INSERT INTO entries (id,goal_id,user_id,date,occurred_at,created_at) VALUES (?,'current','u2','2026-12-03',?,?)").run('x'+i, i, i)
      sqlite.prepare("INSERT INTO entry_amounts VALUES (?,'c',1)").run('x'+i)
    }
    const { query, context } = await ctx()
    expect((await context('late', 'hello')).workoutOwnerHabits).toMatchObject({
      member: 'm2', entries: 31, activeDays: 1, repeatedSets: [{ value: '1 Running', entries: 30 }],
    })
    const args = { member: 'm2', activity: 'Running', from: '2026-12-03' }
    expect(await query('get_patterns', args)).toMatchObject({
      matchingEntries: 31, activeDays: 1, busiestDays: [{ entries: 31 }],
      busiestHours: [{ value: '18:00', entries: 30 }, { value: '16:00', entries: 1 }],
      repeatedTimes: [{ value: '18:00:00', entries: 30 }],
      submissionBatches: [{ entries: 30 }],
    })
    expect(await query('get_entries', { ...args, groupBy: 'day' })).toMatchObject({ rows: [['2026-12-03',34]] })
    expect(await query('get_entries', { beforeTime: '99:99' })).toHaveProperty('error')
    expect(await query('get_entries', { member: 'unknown' })).toHaveProperty('error')
    const seen = new Set<string>()
    let offset: number | null = 0
    do {
      const p = await query('get_entries', { ...args, offset }) as { rows: {entry: string}[]; nextOffset: number | null }
      expect(JSON.stringify(p).length).toBeLessThan(2600)
      p.rows.forEach(row => seen.add(row.entry))
      offset = p.nextOffset
    } while (offset !== null)
    expect(seen.size).toBe(31)
  })
})

describe('Commissioner publication', () => {
  it('keeps the same character across tool calls and memory resets, separate from group lore', async () => {
    const character = readFileSync('worker/commissioner/personality.md', 'utf8').trim()
    expect(character).not.toBe('')
    await answerMention({ DB: db } as Env, scope, await run(), mention, async () => final)
    const rehearse = async (session: string, notes: string[]) => {
      await investigate(db, { ...scope, session }, mention, async (request, round) => {
        expect(request.instructions).toContain(character)
        expect(request.instructions).not.toContain(draft.groupNote)
        expect(JSON.parse(String(request.input[0].content)).groupNotebook).toEqual(notes)
        return round === 0 ? ask : final
      }, now)
    }
    await rehearse(scope.session, [draft.groupNote])
    await configure(db, scope.groupId, true, true)
    const session = sqlite.prepare('SELECT session FROM commissioner_groups').get()!.session as string
    await rehearse(session, [])
  })

  it('rejects profanity in replies and discards offending notes independently', () => {
    for (const reply of ['What the hell?', 'F**king finally.', 'BULLSHIT', 'Sh\u200bit.', 'F***.']) {
      expect(() => parseDraft({ ...audition, takes: [reply] })).toThrow('Invalid reply')
    }
    const reply = 'The class has voted. Shell out one squat.'
    expect(parseDraft({ takes: [reply], pick: 1, goalNote: 'damn', groupNote: 'One squat owed' }))
      .toEqual({ reply, goalNote: null, groupNote: 'One squat owed' })
  })

  it('keeps only the winning line and drops lore if a clean alternative replaces a stale pick', () => {
    const line = 'I brought a chair for your victory parade.'
    const options = { ...audition, takes: ['What the hell?', line, 'Start walking.'], pick: 2 }
    expect(parseDraft(options)).toEqual({ ...draft, reply: line })
    expect(parseDraft(options, ['I brought a chair for your victory parade!']))
      .toEqual({ reply: 'Start walking.', groupNote: null, goalNote: null })
    expect(parseDraft({ ...options, pick: 1 })).toEqual({ reply: line, goalNote: null, groupNote: null })
    expect(parseDraft({ ...audition, takes: ['Again?', 'Make it two.'] }, ['again!']))
      .toEqual({ reply: 'Make it two.', goalNote: null, groupNote: null })
    expect(parseDraft({ ...audition, takes: ['1,045'] }, ['1,045']).reply).toBe('1,045')
    expect(() => parseDraft({ ...options, pick: 4 })).toThrow('Invalid draft')
    expect(() => parseDraft({ ...options, takes: ['m1 wins', 'e0 is bad'] })).toThrow('Invalid reply')
  })

  it('uses one reply per tag, stores separate notebook pages, clears memory and deletes with parent', async () => {
    const id = await run()
    expect(id).toBeTruthy()
    expect(await run()).toBeNull()
    await answerMention({ DB: db } as Env, scope, id, mention, async () => final)
    expect(getThread()).toMatchObject([{ id: 'tag' }, { id, replyTo: 'tag', userId: null, body: draft.reply }])
    const context = await (await ctx()).context('late','hello')
    expect(context.groupNotebook).toEqual([draft.groupNote])
    expect(context.goalNotebook).toEqual([draft.goalNote])
    expect(context.recentReplies).toMatchObject([{ goal: 'g0', author: 'm1', tag: mention.message, reply: draft.reply }])
    expect(await (await ctx()).query('commissioner_history', { query: 'DENIED' })).toMatchObject({ rows: [{ reply: draft.reply }] })
    expect(await (await ctx()).query('commissioner_history', { query: 'unused' })).toMatchObject({ rows: [] })
    await configure(db, 'team', true, true)
    const newSession = sqlite.prepare('SELECT session FROM commissioner_groups').get()!.session as string
    expect(await (await investigation(db, { ...scope, session: newSession }, now)).query('commissioner_history', {})).toMatchObject({ rows: [] })
    expect((await (await ctx()).context('late','hello')).groupNotebook).toEqual([])
    expect(getThread()).toHaveLength(2)
    sqlite.exec("DELETE FROM comments WHERE id='tag'")
    expect(getThread()).toBeUndefined()
  })
  it('suppresses late replies and notebook changes after opt-out and re-enable', async () => {
    await answerMention({ DB: db } as Env, scope, await run(), mention, async () => {
      await configure(db, 'team', false)
      await configure(db, 'team', true)
      return final
    })
    expect(getThread()).toMatchObject([{ commissionerStatus: 'unavailable' }])
    expect(sqlite.prepare('SELECT group_note FROM commissioner_replies').get()?.group_note).toBeNull()
  })
  it('keeps malformed model output out of the thread and caps tool loops', async () => {
    const loop: Model = vi.fn(async () => ask)
    await expect(investigate(db, scope, mention, loop)).rejects.toThrow('Tool limit')
    expect(loop).toHaveBeenCalledTimes(LIMITS.rounds)
    await answerMention({ DB: db } as Env, scope, await run(), mention, async () => ({ ...final, output: [] }))
    expect(getThread()).toMatchObject([{ commissionerStatus: 'unavailable' }])
  })
  it('keeps the sixth turn for a reply and enforces the tool cap across batches', async () => {
    const batch = (size: number): Turn => ({
      ...ask, output: Array.from({ length: size }, (_, i) => ({ ...ask.output[0], call_id: String(i) })),
    })
    const result = await investigate(db, scope, mention, async (request, round) => {
      if (round === LIMITS.rounds - 1) {
        expect(request.tools).toEqual([])
        return final
      }
      expect(request.tools.length).toBeGreaterThan(0)
      return ask
    }, now)
    expect(result).toEqual(draft)
    await expect(investigate(db, scope, mention, async (_, round) =>
      batch(round ? 2 : LIMITS.tools - 1), now)).rejects.toThrow('Tool limit')
  })
  it('publishes just the selected take and its note in one model call', async () => {
    const raw = { ...audition, takes: ['First try.', 'Catch him, Sam.', 'Last try.'], pick: 2 }
    const model = vi.fn().mockResolvedValue({ ...final, output: [
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(raw) }] },
    ] })
    await answerMention({ DB: db } as Env, scope, await run(), mention, model)
    expect(model).toHaveBeenCalledTimes(1)
    expect(getThread()?.[1].body).toBe('Catch him, Sam.')
    expect((await (await ctx()).context('late', 'hello')).goalNotebook).toEqual([draft.goalNote])
  })
  it('exercises the Cloudflare binding contract and settles all rounds', async () => {
    const call = vi.fn().mockResolvedValueOnce(ask).mockResolvedValueOnce(final)
    const env = { DB: db, AI: { run: call } } as unknown as Env
    const id = await run()
    await answerMention(env, scope, id, mention, cloudflareModel(env, scope, id, new AbortController().signal))
    expect(call).toHaveBeenCalledTimes(2)
    for (const [model, request] of call.mock.calls) {
      expect(model).toBe('openai/gpt-6.2-sol')
      expect(request.reasoning).toEqual({ effort: 'medium' })
      expect(request.max_output_tokens).toBe(LIMITS.outputPerRound)
    }
    expect(call.mock.calls[1][1].input.at(-1)).toMatchObject({ type: 'function_call_output', call_id: 'c1' })
    expect(call.mock.calls[1][2].gateway.id).toBe('tally-commissioner')
    expect(getThread()?.[1].body).toBe(draft.reply)
    expect(sqlite.prepare('SELECT sum(input_tokens) AS n FROM commissioner_usage').get()?.n).toBe(200)
  })
})

describe('Commissioner reservations', () => {
  it('meters all groups together and resets at the UTC month boundary', async () => {
    // Sol costs $2/M input and $10/M output, including reasoning.
    const usedUnits = 4_750_000 - 5 * LIMITS.outputPerRound - 100
    sqlite.prepare("INSERT INTO commissioner_usage VALUES ('old',0,'outside','u3','2026-12-12','2026-12-12',?,100)")
      .run(usedUnits - 500)
    await expect(reserve(db, scope, 'new', 0, 101, now)).rejects.toThrow(BudgetExceeded)
    await reserve(db, scope, 'last', 0, 100, now)
    await reserve(db, scope, 'new', 0, 1, new Date('2027-01-01T00:00:01Z'))
  })
  it('limits member and group starts even after deleting comments, and rejects duplicate calls', async () => {
    await reserve(db, scope, 'a', 0, 200, now)
    await expect(reserve(db, scope, 'a', 0, 200, now)).rejects.toThrow(BudgetExceeded)
    await settle(db, 'a', 0, 100, 50)
    for (let i = 1; i < LIMITS.memberRuns; i++) {
      await reserve(db, scope, 'a'+i, 0, 200, now)
      await settle(db, 'a'+i, 0, 100, 50)
    }
    sqlite.exec('DELETE FROM comments')
    await expect(reserve(db, scope, 'more', 0, 10, now)).rejects.toThrow(BudgetExceeded)
    for (let i = LIMITS.memberRuns; i < LIMITS.groupRuns; i++) {
      const actor = 'extra' + Math.floor(i / LIMITS.memberRuns)
      sqlite.prepare('INSERT OR IGNORE INTO users(id,name,email,google_sub,created_at) VALUES (?,?,?,?,1)')
        .run(actor, 'Extra', actor+'@example.com', actor)
      sqlite.prepare("INSERT OR IGNORE INTO memberships(group_id,user_id,joined_at,role) VALUES ('team',?,3,'member')").run(actor)
      await reserve(db, { ...scope, actor }, 'b'+i, 0, 100, now)
      await settle(db, 'b'+i, 0, 100, 50)
    }
    await expect(reserve(db, { ...scope, actor: 'u2' }, 'limit', 0, 10, now)).rejects.toThrow(BudgetExceeded)
  })
  it('stops mid-investigation when the next turn could exceed the group output allowance', async () => {
    sqlite.prepare("INSERT INTO commissioner_usage VALUES ('earlier',0,'team','u2','2026-12-13','2026-12-13',100,?)")
      .run(LIMITS.outputPerDay - LIMITS.outputPerRound)
    await reserve(db, scope, 'last', 0, 100, now)
    expect(sqlite.prepare("SELECT output_tokens FROM commissioner_usage WHERE run_id='last'").get()?.output_tokens)
      .toBe(2_048)
    await settle(db, 'last', 0, 50, 1)
    await expect(reserve(db, scope, 'last', 1, 100, now)).rejects.toThrow(BudgetExceeded)
  })
  it('fails closed on ambiguous failures, input exhaustion or disabled groups', async () => {
    await reserve(db, scope, 'a', 0, LIMITS.inputPerDay - 1, now)
    await expect(reserve(db, scope, 'b', 0, 2, now)).rejects.toThrow(BudgetExceeded)
    await configure(db, 'team', false)
    await expect(reserve(db, scope, 'next', 0, 1, new Date('2026-12-14T12:00Z'))).rejects.toThrow(BudgetExceeded)
  })
})
