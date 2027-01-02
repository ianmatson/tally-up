import type { Component, Entry, GoalSummary, Member } from '../../shared/api'
import { todayIn, isIsoDate } from '../../shared/dates'
import { firstName } from '../../shared/format'
import { crownHistory, crownTallies } from '../../src/lib/crowns'
import { creditLines, totalLogs } from '../../src/lib/goal-totals'
import { componentShares, goalProgress, rankBy } from '../../src/lib/progress'
import { leaderboardScores, memberStreaks } from '../../src/lib/streaks'
import type { Scope } from './budget'
import { effectFor, GROUP_EFFECTS_SQL, groupEffects } from './effects'

// Short identifiers are local to one investigation. No database IDs or unrestricted SQL.
const tools = {
  list_goals: ['Thread goal first, then up to 29 other challenges newest first.', ['offset']],
  get_goal_progress: ['Use for "how are we doing?" and team outlook. Overall completion, days ahead or behind pace, daily requirements and totals for every activity. Targets never reset.', ['goal']],
  get_leaderboard: ['Ranking, share of goal, streaks, activity totals, days and crowns. Compare members side by side. When streaks are on, rank uses leaderboardPoints, which are goalPercent plus streakBonus.', ['goal', 'member', 'other', 'from', 'to', 'offset']],
  get_patterns: ['Habits and roasts. Busiest hours, final ten minutes before midnight, repeated combinations, submission batches and credit across ALL matching entries.', ['goal', 'member', 'activity', 'from', 'to']],
  get_rivalry: ['Compare two members on closed days when BOTH logged. Wins against each other, closest finish and most recent upset by the lower-ranked member. These are head-to-head results, not crowns.', ['member', 'other', 'goal', 'from', 'to']],
  get_entries: ['Exact logs newest first, or groupBy=day for trends. Times in group timezone. Filter by exact activity name. Use returned entry keys with get_thread.', ['goal', 'member', 'activity', 'from', 'to', 'afterTime', 'beforeTime', 'groupBy', 'offset']],
  get_crown_history: ['Closed races and margins. Filter by participant or activity (or overall). No award on ties.', ['goal', 'member', 'activity', 'from', 'to', 'offset']],
  get_thread: ['Recent comments and reactions on one entry.', ['entry']],
  search_comments: ['Find a literal phrase in group comments, optionally within a goal.', ['query', 'goal', 'offset']],
  commissioner_history: ['Recent tags and published replies, optionally for one goal or mentioning a literal phrase in a reply. Find an old dare before celebrating a reversal.', ['goal', 'query', 'offset']],
} as const

export const definitions = Object.entries(tools).map(([name, [description, fields]]) => ({
  type: 'function', name, description, strict: false,
  parameters: {
    type: 'object', additionalProperties: false,
    properties: Object.fromEntries(fields.map((field) => [field, { type: field === 'offset' ? 'integer' : 'string', ...(field === 'groupBy' ? { enum: ['day'] } : {}) }])),
    required: name === 'get_rivalry' ? ['member', 'other'] : name === 'search_comments' ? ['query'] : name === 'get_thread' ? ['entry'] : [],
  },
}))

const round = (n: number) => Math.round(n * 1e6) / 1e6
const dateFilter = (date: string, from = '', to = '9999') => date >= from && date <= to
const MAX_LINES = 8000

// Never cut a JSON row in half or silently drop the tail of a result.
function page<T>(items: T[], offset: number, more = false) {
  const rows: T[] = []
  let size = 0
  for (const item of items) {
    size += JSON.stringify(item).length
    if (rows.length && (rows.length === 20 || size > 2400)) break
    rows.push(item)
  }
  return { rows, nextOffset: more || rows.length < items.length ? offset + rows.length : null }
}

function compact(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

function frequent(values: string[]) {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([value, entries]) => ({ value, entries }))
}

async function loadGoal(db: D1Database, groupId: string, summary: GoalSummary) {
  const [components, logs] = await db.batch([
    db.prepare(`SELECT c.id,c.name,c.unit,c.target,c.weight,c.period FROM components c
      JOIN goals g ON g.id=c.goal_id WHERE g.group_id=? AND g.id=? ORDER BY c.position`).bind(groupId, summary.id),
    db.prepare(`SELECT e.id,e.user_id AS userId,e.date,e.occurred_at AS occurredAt,e.created_at AS createdAt,
        a.component_id AS componentId,a.amount
      FROM entries e JOIN goals g ON g.id=e.goal_id JOIN entry_amounts a ON a.entry_id=e.id
      WHERE g.group_id=? AND g.id=? AND e.date BETWEEN g.start_date AND g.end_date
      ORDER BY e.occurred_at DESC,e.created_at DESC,e.id DESC LIMIT ?`).bind(groupId, summary.id, MAX_LINES + 1),
  ])
  // Never present a partial leaderboard as authoritative.
  if (logs.results.length > MAX_LINES) throw new Error('Goal too large')
  const rows = logs.results as (Pick<Entry, 'id' | 'userId' | 'date' | 'occurredAt' | 'createdAt'> & { componentId: string; amount: number })[]
  const entries = new Map<string, Entry>()
  for (const row of rows) {
    const { componentId, amount, ...fields } = row
    const entry: Entry = entries.get(row.id) ?? { ...fields, amounts: [], comments: [], reactions: [], photoUrl: null, note: null }
    entry.amounts.push({ componentId, amount })
    entries.set(row.id, entry)
  }
  const goal = { ...summary, components: components.results as Component[] }
  const snapshot = { ...goal, ...totalLogs(goal, rows), entries: [...entries.values()] }
  const credited = new Map<string, number>()
  const lines = creditLines(goal, rows)
  for (const line of lines) credited.set(line.id, (credited.get(line.id) ?? 0) + line.contribution)
  return { ...snapshot, credited, lines }
}

export async function investigation(db: D1Database, scope: Scope, now: Date) {
  const { groupId, goalId, timezone, session } = scope
  const today = todayIn(timezone, now)
  const [roster, seasons, groupNotes, goalNotes, active, banner] = await db.batch([
    db.prepare(`SELECT u.id,u.name,m.joined_at AS joinedAt FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.joined_at,u.id LIMIT 101`).bind(groupId),
    db.prepare(`SELECT id,name,start_date AS startDate,end_date AS endDate,archived_at IS NOT NULL AS archived,streaks_from AS streaksFrom,streak_shares AS streakShares
      FROM goals WHERE group_id=? ORDER BY id=? DESC,created_at DESC LIMIT 30`).bind(groupId, goalId),
    db.prepare(`SELECT group_note AS note FROM commissioner_replies WHERE group_id=? AND session=? AND group_note IS NOT NULL ORDER BY created_at DESC LIMIT 8`).bind(groupId, session),
    db.prepare(`SELECT goal_note AS note FROM commissioner_replies WHERE group_id=? AND goal_id=? AND session=? AND goal_note IS NOT NULL ORDER BY created_at DESC LIMIT 6`).bind(groupId, goalId, session),
    db.prepare(GROUP_EFFECTS_SQL).bind(groupId, now.getTime()),
    db.prepare('SELECT body FROM commissioner_banners WHERE group_id=?').bind(groupId),
  ])
  const effects = groupEffects(active.results)
  const pin = effects.commissionerPin
  const members = roster.results as Member[]
  const goals = (seasons.results as (GoalSummary & { streaksFrom: string | null; streakShares: string | null })[]).map(({ streaksFrom, streakShares, ...goal }): GoalSummary =>
    streaksFrom && streakShares ? { ...goal, streak: { from: streaksFrom, shares: JSON.parse(streakShares) as Record<string, number> } } : goal)
  if (goals[0]?.id !== goalId || members.length > 100) throw new Error('Unavailable group')
  const labels = new Map(members.map((m, i) => {
    const first = compact(firstName(m.name), 25)
    const duplicate = members.some(other => other !== m && firstName(other.name) === first)
    const initial = duplicate ? ' ' + (m.name.split(/\s+/)[1]?.[0] ?? '') : ''
    return [m.id, 'm' + (i + 1) + ' ' + first + initial]
  }))
  const who = (id: string) => labels.get(id)?.split(' ')[0] ?? 'former'
  const rosterKeys = new Set(members.map(m => who(m.id)))
  const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const submitted = (e: Entry) => calendar.format(e.createdAt) + ' ' + time.format(e.createdAt)
  const cache = new Map<string, ReturnType<typeof loadGoal>>()
  function data(summary: GoalSummary) {
    if (!cache.has(summary.id)) cache.set(summary.id, loadGoal(db, groupId, summary))
    return cache.get(summary.id)!
  }
  const goalList = goals.map(({ name, startDate, endDate, archived }, i) => ({ goal: 'g' + i, name, startDate, endDate, archived: !!archived }))
  const keys = new Map<string, string>()
  function register(id: string) {
    if (!keys.has(id)) keys.set(id, 'e' + keys.size)
    return keys.get(id)!
  }
  const recipients = new Map(members.map(m => [who(m.id), m.id]))
  const comments = new Map<string, { id: string; userId: string }>()
  async function thread(entryId: string, current = false) {
    const [messages, reactions, bot] = await db.batch<Record<string, unknown>>([
      db.prepare(`SELECT c.id,c.user_id AS author,c.body,a.body AS answer FROM comments c JOIN entries e ON e.id=c.entry_id
        JOIN goals g ON g.id=e.goal_id LEFT JOIN commissioner_replies r ON r.comment_id=c.id AND r.session=?
        LEFT JOIN comments a ON a.id=r.id
        WHERE g.group_id=? AND e.id=? AND c.user_id IS NOT NULL ORDER BY c.created_at DESC,c.id DESC LIMIT 5`).bind(session, groupId, entryId),
      db.prepare(`SELECT r.emoji,r.user_id AS author FROM reactions r JOIN entries e ON e.id=r.entry_id
        JOIN goals g ON g.id=e.goal_id WHERE g.group_id=? AND e.id=? ORDER BY r.created_at DESC LIMIT 15`).bind(groupId, entryId),
      db.prepare("SELECT emoji FROM commissioner_effects WHERE kind='reaction' AND group_id=? AND entry_id=?").bind(groupId, entryId),
    ])
    const show = (row: Record<string, unknown>, index: number) => {
      const key = current && row.id ? 'c' + (index + 1) : undefined
      if (key) comments.set(key, { id: String(row.id), userId: String(row.author) })
      return {
        comment: key, emoji: row.emoji, author: who(String(row.author)),
        body: row.body ? compact(String(row.body), 220) : undefined,
        answer: row.answer ? compact(String(row.answer), 200) : undefined,
      }
    }
    return { lastFiveComments: messages.results.reverse().map(show), reactions: reactions.results.map(show),
      commissionerReaction: bot.results[0]?.emoji }
  }
  async function history(goal?: string, offset = 0, phrase = '') {
    // A reply answers a tagged comment, or the note of an entry.
    const res = await db.prepare(`SELECT a.body,r.created_at,r.goal_id,coalesce(c.body,e.note,'') AS tag,coalesce(c.user_id,e.user_id) AS user_id FROM commissioner_replies r
      JOIN comments a ON a.id=r.id LEFT JOIN comments c ON c.id=r.comment_id LEFT JOIN entries e ON e.id=r.entry_id
      WHERE r.group_id=? AND r.session=? AND (? IS NULL OR r.goal_id=?)
        AND instr(lower(a.body),lower(?))>0 ORDER BY r.created_at DESC,r.id LIMIT 7 OFFSET ?`)
      .bind(groupId, session, goal ?? null, goal ?? null, phrase, offset)
      .all<{ body: string; created_at: number; goal_id: string; user_id: string; tag: string }>()
    return res.results.map(r => ({
      date: todayIn(timezone, new Date(r.created_at)), goal: goalList[goals.findIndex(g => g.id === r.goal_id)]?.goal ?? 'older',
      author: who(r.user_id), tag: compact(r.tag, 110), reply: compact(r.body, 300),
    }))
  }
  function describe(e: Entry, snapshot: Awaited<ReturnType<typeof loadGoal>>) {
    return {
      entry: register(e.id), member: who(e.userId), date: e.date, time: time.format(e.occurredAt),
      submitted: submitted(e),
      creditedGoalPercent: round(100 * (snapshot.credited.get(e.id) ?? 0)),
      logged: e.amounts.map(a => {
        const c = snapshot.components.find(c => c.id === a.componentId)!
        return [c.name, a.amount, c.unit]
      }),
    }
  }
  function patterns(matches: Entry[], snapshot: Awaited<ReturnType<typeof loadGoal>>) {
    const names = new Map(snapshot.components.map(c => [c.id, c.name]))
    const sets = matches.map(e => e.amounts.map(a => a.amount + ' ' + names.get(a.componentId)).sort().join(', '))
    const times = matches.map(e => time.format(e.occurredAt))
    const late = matches.filter((_, i) => times[i] >= '23:50:00')
    const points = (logs: Entry[]) => round(100 * logs.reduce((sum, e) => sum + snapshot.credited.get(e.id)!, 0))
    return {
      matchingEntries: matches.length, activeDays: new Set(matches.map(e => e.date)).size,
      wholeEntryGoalPoints: points(matches),
      lastTenMinutesBeforeMidnight: { entries: late.length, wholeEntryGoalPoints: points(late), busiestDates: frequent(late.map(e => e.date)) },
      busiestHours: frequent(times.map(t => t.slice(0, 2) + ':00')),
      repeatedTimes: frequent(times).filter(r => r.entries > 1),
      submissionBatches: frequent(matches.map(submitted)).filter(r => r.entries > 1),
      busiestDays: frequent(matches.map(e => e.date)),
      combinations: frequent(sets).map(row => ({ ...row, value: compact(row.value, 240) })),
    }
  }
  let currentEntry: Entry | undefined
  async function context(entryId: string, message: string, tagId?: string) {
    const goal = await data(goals[0])
    const entry = goal.entries.find(e => e.id === entryId)
    if (!entry) throw new Error('Entry unavailable')
    currentEntry = entry
    comments.clear()
    if (tagId) comments.set('tag', { id: tagId, userId: scope.actor })
    const progress = goalProgress(goal, timezone, now)
    const ranked = rankBy(leaderboardScores(goal, members, today, timezone, { credited: goal.lines }), s => s.points)
    // Keep all small leagues in view. In larger groups retain the podium and
    // the people in the conversation even if they're far down the board.
    const visible = ranked.filter(({ item }, i) => i < 8 || item.member.id === scope.actor || item.member.id === entry.userId)
    const recent = await history()
    const habits = patterns(goal.entries.filter(e => e.userId === entry.userId), goal)
    return {
      today, timezone, goal: goalList[0], members: [...labels.values()], author: who(scope.actor),
      entry: describe(entry, goal), thread: await thread(entryId, true), message,
      badges: effects.commissionerBadges.map(b => [b.userId === null ? 'self' : who(b.userId), b.emoji, b.label,
        b.expiresAt ? todayIn(timezone, new Date(b.expiresAt)) : null]),
      pinnedComment: pin && { author: who(pin.userId), body: compact(pin.body, 220) },
      currentBanner: (banner.results[0] as { body: string } | undefined)?.body ?? null,
      workoutOwnerHabits: {
        member: who(entry.userId), entries: habits.matchingEntries, activeDays: habits.activeDays,
        repeatedSets: habits.combinations.filter(row => row.entries > 1).slice(0, 2),
        lastTenMinutesBeforeMidnight: habits.lastTenMinutesBeforeMidnight,
      },
      pace: { phase: progress.phase, groupPercent: round(100 * progress.overallFraction), daysLeft: progress.daysLeft, daysAhead: round(progress.daysAhead) },
      groupTotals: progress.components.map(({ component: c, total }) =>
        ({ activity: c.name, unit: c.unit, groupLogged: total, groupTarget: c.target })),
      standings: {
        totalMembers: ranked.length,
        columns: ['member', 'rank', 'creditedGoalPercent', ...(goal.streak ? ['streakBonus'] : []), ...goal.components.map(c => c.name + ' logged')],
        rows: visible.map(({ item, rank }) => [who(item.member.id), rank, round(100 * item.contribution), ...(goal.streak ? [round(100 * item.bonus)] : []),
          ...goal.components.map(c => round(item.byComponent[c.id].amount))]),
      },
      groupNotebook: groupNotes.results.map(r => (r as {note: string}).note),
      goalNotebook: goalNotes.results.map(r => (r as {note: string}).note),
      recentReplies: recent.slice(0, 5),
    }
  }
  async function query(name: string, args: unknown): Promise<unknown> {
    const def = definitions.find(d => d.name === name)
    if (!def || !args || typeof args !== 'object' || Array.isArray(args)) return { error: 'Unknown query' }
    for (const [key, value] of Object.entries(args)) {
      if (!Object.hasOwn(def.parameters.properties, key) ||
        (key === 'offset' ? !Number.isSafeInteger(value) || Number(value) < 0 : typeof value !== 'string' || value.length > 100))
        return { error: 'Invalid filter' }
    }
    const { goal, member, other, from, to, activity, afterTime, beforeTime, entry, query, groupBy, offset = 0 } = args as Record<string, string> & { offset?: number }
    if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) return { error: 'Use an inclusive YYYY-MM-DD range.' }
    if ([afterTime, beforeTime].some(t => t && !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t))) return { error: 'Use HH:mm:ss in group time.' }
    if (groupBy && groupBy !== 'day') return { error: 'Only groupBy=day is supported.' }
    const summary = goals[goalList.findIndex(g => g.goal === (goal ?? 'g0'))]
    if (!summary) return { error: 'Unknown goal. Use list_goals.' }
    if (name === 'list_goals') return page(goalList.slice(offset), offset)
    if (name === 'commissioner_history') {
      const rows = await history(goal ? summary.id : undefined, offset, query)
      return page(rows.slice(0, 6), offset, rows.length > 6)
    }
    if (name === 'get_thread') {
      const key = [...keys].find(([, key]) => key === entry)
      return key ? thread(key[0]) : { error: 'Use an entry key from get_entries.' }
    }
    if (name === 'search_comments') {
      if (!query?.trim()) return { error: 'A phrase is required.' }
      const result = await db.prepare(`SELECT c.user_id AS author,c.body,e.id,e.date FROM comments c
        JOIN entries e ON e.id=c.entry_id JOIN goals g ON g.id=e.goal_id
        WHERE g.group_id=? AND (? IS NULL OR g.id=?) AND c.user_id IS NOT NULL AND instr(lower(c.body),lower(?))>0 ORDER BY c.created_at DESC,c.id LIMIT 9 OFFSET ?`)
        .bind(groupId, goal ?? null, summary.id, query, offset).all<{ author: string; body: string; id: string; date: string }>()
      return page(result.results.slice(0, 8).map(r => ({ entry: register(r.id), author: who(r.author), activityDate: r.date, body: r.body })), offset, result.results.length > 8)
    }
    const filters = [member, other].filter(Boolean)
    if (filters.some(key => !rosterKeys.has(key))) return { error: 'Use a member key like m1.' }
    const match = (id: string) => !filters.length || filters.includes(who(id))
    const snapshot = await data(summary)
    const { components, entries } = snapshot
    if (name === 'get_rivalry') {
      if (!member || !other || member === other) return { error: 'Pick two different roster keys for member and other.' }
      const ranks = rankBy(leaderboardScores(snapshot, members, today, timezone, { credited: snapshot.lines }), s => s.points)
      const position = (key: string) => ranks.find(r => who(r.item.member.id) === key)!.rank
      const lower = position(member) > position(other) ? member : position(member) < position(other) ? other : null
      const days = new Map<string, Map<string, number>>()
      for (const e of entries) {
        if (!match(e.userId) || e.date >= today || !dateFilter(e.date, from, to)) continue
        const totals = days.get(e.date) ?? new Map<string, number>()
        const key = who(e.userId)
        totals.set(key, (totals.get(key) ?? 0) + snapshot.credited.get(e.id)!)
        days.set(e.date, totals)
      }
      const wins = { [member]: 0, [other]: 0 }
      const finishes = [...days].flatMap(([date, totals]) => {
        if (totals.size !== 2) return []
        const gap = round(100 * (totals.get(member)! - totals.get(other)!))
        if (!gap) return []
        const winner = gap > 0 ? member : other
        wins[winner]++
        return [{ date, winner, marginGoalPoints: Math.abs(gap) }]
      })
      const sharedDays = [...days.values()].filter(d => d.size === 2).length
      const lastUpset = finishes.find(f => f.winner === lower)
      return { sharedDays, wins, ties: sharedDays - finishes.length,
        closest: finishes.sort((a, b) => a.marginGoalPoints - b.marginGoalPoints)[0] ?? null,
        lastWinByCurrentlyLowerRanked: lastUpset ?? null }
    }
    if (activity && !(activity === 'overall' && name === 'get_crown_history') && !components.some(c => c.name === activity)) return { error: 'Choose an activity', names: components.map(c => c.name) }
    if (name === 'get_entries' || name === 'get_patterns') {
      const matches = entries.filter(e => match(e.userId) && dateFilter(e.date, from, to)
        && (!afterTime || time.format(e.occurredAt) >= afterTime) && (!beforeTime || time.format(e.occurredAt) <= beforeTime)
        && (!activity || e.amounts.some(a => components.some(c => c.id === a.componentId && c.name === activity))))
      if (name === 'get_patterns') return patterns(matches, snapshot)
      if (groupBy === 'day') {
        const days = new Map<string, Map<string, number>>()
        for (const e of matches) {
          const amounts = days.get(e.date) ?? new Map<string, number>()
          for (const a of e.amounts) amounts.set(a.componentId, (amounts.get(a.componentId) ?? 0) + a.amount)
          days.set(e.date, amounts)
        }
        const selected = components.filter(c => !activity || activity === c.name)
        return { columns: ['date', ...selected.map(c => c.name + ' (' + c.unit + ')')], count: days.size,
          ...page([...days].slice(offset).map(([date, totals]) => [date, ...selected.map(c => round(totals.get(c.id) ?? 0))]), offset) }
      }
      return { count: matches.length, ...page(matches.slice(offset, offset + 16).map(e => describe(e, snapshot)), offset, offset + 16 < matches.length) }
    }
    if (name === 'get_crown_history') {
      const shares = componentShares(components)
      const races = crownHistory(snapshot, today).flatMap(a => {
        const c = components.find(c => c.id === a.componentId)
        const category = c?.name ?? 'overall'
        if ((activity && category !== activity) || !dateFilter(a.start, from, to)) return []
        const place = member ? a.places.find(p => p.userIds.some(match)) : a.places[1]
        if (member && !place) return []
        const rival = place === a.places[0] ? a.places[1] : place
        const factor = c ? c.target / shares.get(c.id)! : 100
        const top = a.places[0].contribution
        return [{ start: a.start, activity: category, crowns: a.count, winner: who(a.userId),
          unit: c?.unit ?? 'goal percentage points', winningCredit: round(top * factor),
          comparedWith: rival?.userIds.map(who), margin: rival ? round((top - rival.contribution) * factor) : null }]
      }).sort((a, b) => b.start.localeCompare(a.start))
      return { count: races.length, ...page(races.slice(offset), offset) }
    }
    if (name === 'get_goal_progress') {
      const p = goalProgress(snapshot, timezone, now)
      return { startDate: summary.startDate, endDate: summary.endDate, phase: p.phase, percent: round(100 * p.overallFraction), daysLeft: p.daysLeft, daysAhead: round(p.daysAhead),
        activities: p.components.map(({ component: c, total, neededPerDay }) => ({
          name: c.name, unit: c.unit, wholeGoalTarget: c.target, crownPeriod: c.period, total, neededPerDay: round(neededPerDay),
        })) }
    }
    if (name !== 'get_leaderboard') return { error: 'Unknown tool' }
    const credit = snapshot.lines.filter(e => dateFilter(e.date, from, to))
    const crowns = crownTallies(snapshot, today)
    const streaks = memberStreaks(snapshot, members, today, timezone)
    return page(rankBy(leaderboardScores(snapshot, members, today, timezone, { credited: credit, streaks }), s => s.points).filter(r => match(r.item.member.id))
      .slice(offset).map(({ item, rank }) => ({
        member: who(item.member.id), rank, goalPercent: round(100 * item.contribution),
        ...(snapshot.streak && { streakBonus: round(100 * item.bonus), leaderboardPoints: round(100 * item.points), streakDays: streaks.get(item.member.id)?.days ?? 0 }),
        activeDays: new Set(credit.filter(e => e.userId === item.member.id).map(e => e.date)).size,
        goalCrowns: crowns.get(item.member.id)?.total ?? 0,
        logged: components.map(c => [c.name, round(item.byComponent[c.id].amount), c.unit]),
      })), offset)
  }
  function propose(name: string, fields: unknown) {
    if (!currentEntry) throw new Error('Missing entry')
    return effectFor(name, fields, effects, recipients, comments, currentEntry)
  }
  return { context, query, propose }
}
