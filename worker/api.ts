import { achievementStatements, GROUP_TITLES_SQL } from './achievements'
import { allEntries, crewStats, entryPage, singleEntry } from './feed'
import { editedStreak } from '../src/lib/streaks'
import { goalScores } from './goal-totals'
import { groupOutcomes } from './history'
import { handOverSql, OWNER_TO_ACTOR_SQL, removeMemberSql, SET_ROLE_SQL } from './membership'
import { type EarnedTitle } from '../shared/achievements'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type {
  Comment,
  CommentMention,
  Component,
  EntryInput,
  GoalResponse,
  GoalSummary,
  GoalWithEntries,
  GroupDetail,
  GroupSummary,
  InvitePreview,
  Member,
  NotificationConfig,
  NotificationSettings,
} from '../shared/api'
import { LIVE_CLIENT_HEADER, type LiveEvent } from '../shared/live'
import { DAY_MS, todayIn } from '../shared/dates'
import { firstName } from '../shared/format'
import { LIMITS } from '../shared/limits'
import { type ActivityLine, describeActivity } from '../shared/units'
import { GROUP_EFFECTS_SQL, groupEffects } from './commissioner/effects'
import { answerMention, configure, setPersonality, startMention } from './commissioner'
import { COMMENTS_SQL, createComment, threads, type CommentRow } from './comments'
import { mentionsCommissioner, normalizeReaction } from '../shared/social'
import { openedFromGoalLink, track } from './analytics'
import { type AppEnv, currentUser } from './auth'
import { openLive, publishLive, publishRemoval } from './live-events'
import { notifyUsers, type PushPayload } from './notifications'
import {
  CLEAR_AMOUNTS_SQL, DELETE_EMPTY_ENTRIES_SQL, ENTRY_ACTIVITY_SQL, GOAL_COMPONENT_COUNT_SQL, INSERT_AMOUNTS_SQL,
  mentionStatements, noteMentions,
} from './entries'
import { DETACH_PHOTO_SQL, INSERT_PHOTO_SQL, MEMBER_PHOTO_SQL, PHOTO_MAX_BYTES, PHOTO_TYPE } from './photos'
import { profile } from './profile'
import {
  ALL_DAYS_MASK,
  badRequest,
  jsonBody,
  parseComment,
  parseEnabled,
  parseEndpoint,
  parseEntry,
  parseGoal,
  type ParsedComponent,
  parseName,
  parseNewGroup,
  parsePersonality,
  parseRole,
  parseSettingsChange,
  parseSubscription,
} from './validate'

type Role = 'member' | 'admin'
type GroupRow = { id: string; name: string; owner_id: string; role: Role; timezone: string; invite_code: string; achievements_enabled: number; streaks_enabled: number; commissioner_enabled: number; commissioner_personality: string | null }
type GoalRow = { id: string; group_id: string; name: string; start_date: string; end_date: string; archived_at: number | null; streaks_from: string | null; streak_shares: string | null }
type GoalAccessRow = GoalRow & { role: Role; timezone: string }

const INVITE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const INVITE_LENGTH = 10

const MEMBER_GROUP_SQL = `SELECT g.id, g.name, g.owner_id, m.role, g.timezone, g.invite_code, g.streaks_enabled,
  EXISTS (SELECT 1 FROM commissioner_groups WHERE group_id = g.id) AS commissioner_enabled,
  (SELECT body FROM commissioner_personalities WHERE group_id = g.id) AS commissioner_personality,
  EXISTS (SELECT 1 FROM achievement_groups WHERE group_id = g.id) AS achievements_enabled FROM groups g
  JOIN memberships m ON m.group_id = g.id AND m.user_id = ?
  WHERE g.id = ?`

const MEMBERS_SQL = `SELECT u.id, u.name, u.avatar_url AS avatarUrl, m.joined_at AS joinedAt, m.role = 'admin' AS isAdmin FROM users u JOIN memberships m ON m.user_id = u.id
  WHERE m.group_id = ? ORDER BY m.joined_at`

const MEMBER_GOAL_SQL = `SELECT go.*, m.role, g.timezone FROM goals go
  JOIN groups g ON g.id = go.group_id
  JOIN memberships m ON m.group_id = go.group_id AND m.user_id = ?
  WHERE go.id = ?`

function notFound(): never {
  throw new HTTPException(404, { message: 'Not found' })
}

function forbidden(): never {
  throw new HTTPException(403, { message: 'Only a group admin can do this' })
}

/** Goals that are not over, for a group (?1) on a day (?2). */
const RUNNING_SQL = 'group_id = ?1 AND archived_at IS NULL AND end_date >= ?2'
const EVEN_SHARE_SQL = `1.0 / ((SELECT COUNT(*) FROM memberships WHERE group_id = ?1) * (julianday(end_date) - julianday(start_date) + 1))`

/** Streaks start from nothing today, or on the first day of a goal that has yet to start. */
const START_STREAKS_SQL = `UPDATE goals SET streaks_from = MAX(start_date, ?2), streak_shares = json_object(start_date, ${EVEN_SHARE_SQL})
  WHERE ${RUNNING_SQL} AND streak_shares IS NULL`

/** Once someone joins there is less for each member to do. Nothing raises it when someone leaves. */
const LOWER_SHARES_SQL = `UPDATE goals SET streak_shares = (
    SELECT json_group_object(day, share) FROM (
      SELECT key AS day, CASE WHEN key >= ?2 THEN MIN(value, ${EVEN_SHARE_SQL}) ELSE value END AS share FROM json_each(streak_shares)
      UNION ALL
      SELECT ?2, MIN(value, ${EVEN_SHARE_SQL}) FROM (SELECT value FROM json_each(streak_shares) WHERE key <= ?2 ORDER BY key DESC LIMIT 1)
        WHERE NOT EXISTS (SELECT 1 FROM json_each(streak_shares) WHERE key = ?2)))
  WHERE ${RUNNING_SQL} AND streak_shares IS NOT NULL`

const userId = (c: Context<AppEnv>) => currentUser(c).id


function inBackground(c: Context<AppEnv>, work: Promise<unknown>) {
  c.executionCtx.waitUntil(work.catch((error) => console.error('Background work failed', error)))
}

/** Tells the group's other open apps about a change that was just saved. */
const tellGroup = (c: Context<AppEnv>, groupId: string, event: LiveEvent) =>
  inBackground(c, publishLive(c.env, groupId, event, c.req.header(LIVE_CLIENT_HEADER)))

function newInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(INVITE_LENGTH))
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('')
}

function toGoalSummary(row: GoalRow): GoalSummary {
  const streak = row.streaks_from && row.streak_shares ? { from: row.streaks_from, shares: JSON.parse(row.streak_shares) as Record<string, number> } : undefined
  return { id: row.id, name: row.name, startDate: row.start_date, endDate: row.end_date, archived: row.archived_at !== null, ...(streak && { streak }) }
}

async function memberGroup(db: D1Database, groupId: string, uid: string): Promise<GroupRow> {
  return (await db.prepare(MEMBER_GROUP_SQL).bind(uid, groupId).first<GroupRow>()) ?? notFound()
}

async function adminGroup(db: D1Database, groupId: string, uid: string): Promise<GroupRow> {
  const group = await memberGroup(db, groupId, uid)
  if (group.role !== 'admin') forbidden()
  return group
}

/** The Commissioner is only for the group that has titles. See migration 0024. */
function assertCommissionerAllowed(group: GroupRow) {
  if (group.achievements_enabled !== 1) throw new HTTPException(403, { message: 'The Commissioner is not available for this group' })
}

async function memberGoal(db: D1Database, goalId: string, uid: string): Promise<GoalAccessRow> {
  return (await db.prepare(MEMBER_GOAL_SQL).bind(uid, goalId).first<GoalAccessRow>()) ?? notFound()
}

function assertGoalOpen(goal: GoalRow) {
  if (goal.archived_at !== null) badRequest('This goal has ended and can no longer be changed')
}

async function openOwnedGoal(db: D1Database, goalId: string, uid: string): Promise<GoalAccessRow> {
  const goal = await memberGoal(db, goalId, uid)
  if (goal.role !== 'admin') forbidden()
  assertGoalOpen(goal)
  return goal
}

// Far above what anyone logs by hand. They stop one account from filling the database.
const DAILY_LIMITS = {
  entries: { max: 100, message: 'You have logged as much as you can in one day. Try again tomorrow.' },
  comments: { max: 300, message: 'You have commented as much as you can in one day. Try again tomorrow.' },
}

async function assertUnderDailyLimit(db: D1Database, table: keyof typeof DAILY_LIMITS, uid: string) {
  const { max, message } = DAILY_LIMITS[table]
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ? AND created_at > ?`).bind(uid, Date.now() - DAY_MS).first<{ n: number }>()
  if (row!.n >= max) throw new HTTPException(429, { message })
}

async function assertRoomForGroup(db: D1Database, uid: string) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?').bind(uid).first<{ n: number }>()
  if (row!.n >= LIMITS.groups) badRequest(`You can be in up to ${LIMITS.groups} groups. Leave one to join or create another.`)
}

const CLOCK_SKEW_MS = 5 * 60_000

async function loggableDate(db: D1Database, goal: GoalAccessRow, input: EntryInput): Promise<string> {
  if (input.occurredAt > Date.now() + CLOCK_SKEW_MS) badRequest('You cannot log progress in the future')
  const date = todayIn(goal.timezone, new Date(input.occurredAt))
  if (date < goal.start_date || date > goal.end_date) badRequest('The date must be inside the goal period')
  const ids = JSON.stringify(input.amounts.map((line) => line.componentId))
  const found = await db.prepare(GOAL_COMPONENT_COUNT_SQL).bind(goal.id, ids).first<{ n: number }>()
  if (found?.n !== input.amounts.length) badRequest('That activity is not part of this goal')
  return date
}

async function editableEntry(db: D1Database, entryId: string, uid: string): Promise<GoalAccessRow & { entry_id: string }> {
  const row = await db
    .prepare(
      `SELECT go.*, m.role, g.timezone, e.id AS entry_id, e.user_id AS entry_user_id FROM entries e
       JOIN goals go ON go.id = e.goal_id
       JOIN groups g ON g.id = go.group_id
       JOIN memberships m ON m.group_id = g.id AND m.user_id = ?
       WHERE e.id = ?`,
    )
    .bind(uid, entryId)
    .first<GoalAccessRow & { entry_id: string; entry_user_id: string }>()
  if (!row) notFound()
  if (row.entry_user_id !== uid && row.role !== 'admin') forbidden()
  assertGoalOpen(row)
  return row
}

/** Ids for every component up front, so a relation can point at a component created in the same save. */
const componentIds = (components: ParsedComponent[]) => components.map((comp) => comp.id ?? crypto.randomUUID())

const relativeId = (ids: string[], comp: ParsedComponent) => (comp.relativeTo === null ? null : ids[comp.relativeTo])

function insertComponent(db: D1Database, goalId: string, comp: ParsedComponent, ids: string[], position: number) {
  return db
    .prepare(
      'INSERT INTO components (id, goal_id, name, unit, target, weight, period, position, relative_to, ratio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(ids[position], goalId, comp.name, comp.unit, comp.target, comp.weight, comp.period ?? 'day', position, relativeId(ids, comp), comp.ratio)
}

export const api = new Hono<AppEnv>()

api.get('/me', (c) => c.json({ user: c.get('user') }))

api.use(async (c, next) => {
  if (!c.get('user')) throw new HTTPException(401, { message: 'Sign in to continue' })
  if (c.req.method !== 'GET' && !(await c.env.WRITE_RATE_LIMITER.limit({ key: userId(c) })).success) {
    throw new HTTPException(429, { message: 'You are going too fast. Wait a minute and try again.' })
  }
  await next()
})

api.route('/me', profile)

api.get('/groups', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT g.id, g.name, m.role = 'admin' AS isAdmin,
       (SELECT COUNT(*) FROM memberships WHERE group_id = g.id) AS memberCount
     FROM groups g JOIN memberships m ON m.group_id = g.id AND m.user_id = ?1
     ORDER BY m.joined_at`,
  )
    .bind(userId(c))
    .all<Omit<GroupSummary, 'isAdmin'> & { isAdmin: number }>()
  return c.json(results.map<GroupSummary>((r) => ({ ...r, isAdmin: r.isAdmin === 1 })))
})

api.post('/groups', async (c) => {
  const { name, timezone } = parseNewGroup(await jsonBody(c))
  await assertRoomForGroup(c.env.DB, userId(c))
  const id = crypto.randomUUID()
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO groups (id, name, owner_id, timezone, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
      id,
      name,
      userId(c),
      timezone,
      newInviteCode(),
      now,
    ),
    c.env.DB.prepare("INSERT INTO memberships (group_id, user_id, joined_at, role) VALUES (?, ?, ?, 'admin')").bind(id, userId(c), now),
  ])
  track(c, 'group_created', {}, userId(c))
  return c.json({ id }, 201)
})

api.get('/groups/:groupId', async (c) => {
  const groupId = c.req.param('groupId')
  const db = c.env.DB
  const [access, members, goals, titles, effects, banners] = await db.batch([
    db.prepare(MEMBER_GROUP_SQL).bind(userId(c), groupId),
    db.prepare(MEMBERS_SQL).bind(groupId),
    db.prepare('SELECT * FROM goals WHERE group_id = ? ORDER BY created_at DESC').bind(groupId),
    db.prepare(GROUP_TITLES_SQL).bind(groupId),
    db.prepare(GROUP_EFFECTS_SQL).bind(groupId, Date.now()),
    db.prepare(`SELECT b.reply_id AS id, b.body, d.user_id IS NOT NULL AS dismissed
      FROM commissioner_banners b LEFT JOIN commissioner_banner_dismissals d
        ON d.reply_id=b.reply_id AND d.user_id=? WHERE b.group_id=?`).bind(userId(c), groupId),
  ])
  const group = (access.results[0] as GroupRow | undefined) ?? notFound()
  const banner = banners.results[0] as { id: string; body: string; dismissed: number } | undefined
  const isAdmin = group.role === 'admin'
  const detail: GroupDetail = {
    id: group.id,
    name: group.name,
    timezone: group.timezone,
    isAdmin,
    inviteCode: isAdmin ? group.invite_code : null,
    members: (members.results as (Omit<Member, 'isAdmin'> & { isAdmin: number })[]).map((m) => ({
      ...m,
      isAdmin: m.isAdmin === 1,
      selectedTitle: group.achievements_enabled === 1 ? (titles.results as EarnedTitle[]).find((t) => t.userId === m.id)?.titleId ?? null : null,
    })),
    commissionerEnabled: group.commissioner_enabled === 1,
    ...(isAdmin && { commissionerPersonality: group.commissioner_personality }),
    commissionerBanner: banner ? { ...banner, dismissed: !!banner.dismissed } : null,
    ...groupEffects(effects.results),
    achievementsEnabled: group.achievements_enabled === 1,
    streaksEnabled: group.streaks_enabled === 1,
    earnedTitles: group.achievements_enabled === 1 ? titles.results as EarnedTitle[] : [],
    goals: (goals.results as GoalRow[]).map(toGoalSummary),
  }
  return c.json(detail)
})

const LIVE_CLIENT = /^[\w-]{1,64}$/

api.get('/groups/:groupId/live', async (c) => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new HTTPException(426, { message: 'Connect with a WebSocket' })
  // Browsers let any site open a WebSocket with this site's cookies, and csrf() only looks at writes.
  if (c.req.header('origin') !== new URL(c.req.url).origin) throw new HTTPException(403, { message: 'Forbidden' })
  const client = c.req.query('client') ?? ''
  if (!LIVE_CLIENT.test(client)) badRequest('Unknown client')
  const group = await memberGroup(c.env.DB, c.req.param('groupId'), userId(c))
  return openLive(c.env, group.id, userId(c), client)
})

api.get('/groups/:groupId/outcomes', async (c) => {
  const db = c.env.DB
  const group = await memberGroup(db, c.req.param('groupId'), userId(c))
  const [members, goals] = await db.batch([
    db.prepare(MEMBERS_SQL).bind(group.id),
    db.prepare('SELECT * FROM goals WHERE group_id = ? ORDER BY created_at DESC').bind(group.id),
  ])
  const roster = (members.results as (Omit<Member, 'isAdmin'> & { isAdmin: number })[]).map((m) => ({ ...m, isAdmin: m.isAdmin === 1 }))
  return c.json(await groupOutcomes(db, group, (goals.results as GoalRow[]).map(toGoalSummary), roster, userId(c), (work) => inBackground(c, work)))
})

api.patch('/groups/:groupId', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const name = parseName(await jsonBody(c))
  await c.env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, group.id).run()
  tellGroup(c, group.id, { type: 'group' })
  return c.body(null, 204)
})

api.put('/groups/:groupId/streaks', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const enabled = parseEnabled(await jsonBody(c), 'streaks')
  const db = c.env.DB
  // Streaks start from nothing the day they are turned on, and leave finished goals as they are.
  const today = todayIn(group.timezone)
  await db.batch([
    db.prepare('UPDATE groups SET streaks_enabled = ? WHERE id = ?').bind(enabled ? 1 : 0, group.id),
    ...(enabled
      ? [db.prepare(START_STREAKS_SQL).bind(group.id, today)]
      : [db.prepare(`UPDATE goals SET streaks_from = NULL, streak_shares = NULL WHERE ${RUNNING_SQL}`).bind(group.id, today)]),
  ])
  tellGroup(c, group.id, { type: 'all' })
  return c.body(null, 204)
})

api.put('/groups/:groupId/commissioner', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const enabled = parseEnabled(await jsonBody(c), 'the Commissioner')
  if (enabled) assertCommissionerAllowed(group)
  await configure(c.env.DB, group.id, enabled)
  tellGroup(c, group.id, { type: 'group' })
  return c.body(null, 204)
})

api.put('/groups/:groupId/commissioner/personality', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  assertCommissionerAllowed(group)
  await setPersonality(c.env.DB, group.id, parsePersonality(await jsonBody(c)))
  return c.body(null, 204)
})

api.delete('/groups/:groupId/commissioner/memory', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  await configure(c.env.DB, group.id, true, true)
  return c.body(null, 204)
})

api.post('/groups/:groupId/commissioner/banners/:id/dismiss', async (c) => {
  const { groupId, id } = c.req.param()
  const actor = userId(c)
  await memberGroup(c.env.DB, groupId, actor)
  // A retry or a tap on an already replaced banner succeeds without hiding its successor.
  await c.env.DB.prepare(`INSERT OR IGNORE INTO commissioner_banner_dismissals (reply_id,user_id)
    SELECT reply_id,? FROM commissioner_banners WHERE group_id=? AND reply_id=?`)
    .bind(actor, groupId, id).run()
  return c.body(null, 204)
})

api.delete('/groups/:groupId/commissioner/effects/:id', async (c) => {
  const { groupId, id } = c.req.param()
  const result = await c.env.DB.prepare(`DELETE FROM commissioner_effects WHERE group_id=? AND reply_id=?
    AND EXISTS (SELECT 1 FROM memberships m WHERE m.group_id=commissioner_effects.group_id
      AND m.user_id=? AND (m.role='admin' OR m.user_id=commissioner_effects.user_id))`)
    .bind(groupId, id, userId(c)).run()
  if (!result.meta.changes) {
    const banner = await c.env.DB.prepare(`DELETE FROM commissioner_banners WHERE group_id=? AND reply_id=?
      AND EXISTS (SELECT 1 FROM memberships WHERE group_id=commissioner_banners.group_id AND user_id=? AND role='admin')`)
      .bind(groupId, id, userId(c)).run()
    if (!banner.meta.changes) notFound()
  }
  // It may have been a reaction, which shows on a log.
  tellGroup(c, groupId, { type: 'all' })
  return c.body(null, 204)
})

api.delete('/groups/:groupId/commissioner/effects', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM commissioner_effects WHERE group_id=?').bind(group.id),
    c.env.DB.prepare('DELETE FROM commissioner_banners WHERE group_id=?').bind(group.id),
    c.env.DB.prepare("UPDATE commissioner_replies SET status='unavailable' WHERE group_id=? AND status='pending'").bind(group.id),
  ])
  tellGroup(c, group.id, { type: 'all' })
  return c.body(null, 204)
})

api.post('/groups/:groupId/invite-code', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const inviteCode = newInviteCode()
  await c.env.DB.prepare('UPDATE groups SET invite_code = ? WHERE id = ?').bind(inviteCode, group.id).run()
  return c.json({ inviteCode })
})

api.delete('/groups/:groupId/members/:userId', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const memberId = c.req.param('userId')
  if (memberId === userId(c)) badRequest('Leave the group from the members list instead')
  await c.env.DB.batch(
    [OWNER_TO_ACTOR_SQL, ...removeMemberSql('admin')].map((sql) => c.env.DB.prepare(sql).bind(memberId, group.id, userId(c))),
  )
  inBackground(c, publishRemoval(c.env, group.id, memberId))
  return c.body(null, 204)
})

api.put('/groups/:groupId/members/:userId/role', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const memberId = c.req.param('userId')
  if (memberId === userId(c)) badRequest('You cannot change your own role')
  const role = parseRole(await jsonBody(c))
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare(SET_ROLE_SQL).bind(memberId, group.id, userId(c), role),
    c.env.DB.prepare(OWNER_TO_ACTOR_SQL).bind(memberId, group.id, userId(c)),
  ])
  if (!updated.meta.changes) notFound()
  tellGroup(c, group.id, { type: 'group' })
  return c.body(null, 204)
})

api.delete('/groups/:groupId/membership', async (c) => {
  const group = await memberGroup(c.env.DB, c.req.param('groupId'), userId(c))
  await c.env.DB.batch(
    [...handOverSql('group'), ...removeMemberSql('self')].map((sql) => c.env.DB.prepare(sql).bind(userId(c), group.id)),
  )
  inBackground(c, publishRemoval(c.env, group.id, userId(c)))
  return c.body(null, 204)
})

api.get('/invites/:code', async (c) => {
  const preview = await c.env.DB.prepare(
    `SELECT g.id AS groupId, g.name AS groupName,
       (SELECT COUNT(*) FROM memberships WHERE group_id = g.id) AS memberCount,
       EXISTS (SELECT 1 FROM memberships WHERE group_id = g.id AND user_id = ?) AS alreadyMember
     FROM groups g WHERE g.invite_code = ?`,
  )
    .bind(userId(c), c.req.param('code'))
    .first<Omit<InvitePreview, 'alreadyMember'> & { alreadyMember: number }>()
  if (!preview) notFound()
  return c.json<InvitePreview>({ ...preview, alreadyMember: preview.alreadyMember === 1 })
})

api.post('/invites/:code', async (c) => {
  const group = await c.env.DB.prepare(
    `SELECT g.id, g.timezone, (SELECT COUNT(*) FROM memberships WHERE group_id = g.id) AS memberCount,
       EXISTS (SELECT 1 FROM memberships WHERE group_id = g.id AND user_id = ?) AS alreadyMember
     FROM groups g WHERE g.invite_code = ?`,
  )
    .bind(userId(c), c.req.param('code'))
    .first<{ id: string; timezone: string; memberCount: number; alreadyMember: number }>()
  if (!group) notFound()
  if (group.alreadyMember) return c.json({ groupId: group.id })
  if (group.memberCount >= LIMITS.groupMembers) badRequest(`This group is full. A group can have ${LIMITS.groupMembers} members.`)
  await assertRoomForGroup(c.env.DB, userId(c))
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO memberships (group_id, user_id, joined_at) VALUES (?, ?, ?)').bind(group.id, userId(c), Date.now()),
    c.env.DB.prepare(LOWER_SHARES_SQL).bind(group.id, todayIn(group.timezone)),
  ])
  track(c, 'group_joined', {}, userId(c))
  tellGroup(c, group.id, { type: 'group' })
  return c.json({ groupId: group.id })
})

api.post('/groups/:groupId/goals', async (c) => {
  const group = await adminGroup(c.env.DB, c.req.param('groupId'), userId(c))
  const input = parseGoal(await jsonBody(c))
  const goalId = crypto.randomUUID()
  const ids = componentIds(input.components)
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE goals SET archived_at = ? WHERE group_id = ? AND archived_at IS NULL').bind(now, group.id),
    c.env.DB.prepare('INSERT INTO goals (id, group_id, name, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
      goalId,
      group.id,
      input.name,
      input.startDate,
      input.endDate,
      now,
    ),
    ...(group.streaks_enabled === 1 ? [c.env.DB.prepare(START_STREAKS_SQL).bind(group.id, todayIn(group.timezone))] : []),
    ...input.components.map((comp, position) => insertComponent(c.env.DB, goalId, comp, ids, position)),
  ])
  const days = Math.round((Date.parse(input.endDate) - Date.parse(input.startDate)) / DAY_MS) + 1
  track(c, 'goal_created', { days, activities: input.components.length, from_goal_link: openedFromGoalLink(c) }, userId(c))
  tellGroup(c, group.id, { type: 'all' })
  return c.json({ id: goalId }, 201)
})

/** A goal with every log. Only for apps left open since before the feed came in pages. Nothing current asks for it. */
async function goalWithEntries(db: D1Database, goal: GoalRow): Promise<GoalWithEntries> {
  const [{ results: components }, entries] = await Promise.all([
    db.prepare('SELECT id, name, unit, target, weight, period, relative_to AS relativeTo, ratio FROM components WHERE goal_id = ? ORDER BY position').bind(goal.id).all<Component>(),
    allEntries(db, goal.id),
  ])
  return { ...toGoalSummary(goal), components, entries }
}

api.get('/goals/:goalId', async (c) => c.json(await goalWithEntries(c.env.DB, await memberGoal(c.env.DB, c.req.param('goalId'), userId(c)))))

const LAST_LOGGED_SQL = `SELECT component_id AS id FROM entry_amounts
  WHERE entry_id = (SELECT id FROM entries WHERE goal_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1)`

api.get('/goals/:goalId/totals', async (c) => {
  const db = c.env.DB
  const goalId = c.req.param('goalId')
  // Read alongside the membership check, which throws before any of it is sent.
  const [goal, scores, lastLogged] = await Promise.all([
    memberGoal(db, goalId, userId(c)),
    goalScores(db, [goalId], (work) => inBackground(c, work)),
    db.prepare(LAST_LOGGED_SQL).bind(goalId, userId(c)).all<{ id: string }>(),
  ])
  const { saved, ...scored } = scores.get(goalId) ?? notFound()
  const detail: GoalResponse = { ...toGoalSummary(goal), ...scored, ...saved, lastLogged: lastLogged.results.map((row) => row.id) }
  if (goal.archived_at !== null || todayIn(goal.timezone) > goal.end_date) detail.crew = await crewStats(db, goalId)
  return c.json(detail)
})

api.get('/goals/:goalId/entries', async (c) => {
  const goalId = c.req.param('goalId')
  const [, page] = await Promise.all([memberGoal(c.env.DB, goalId, userId(c)), entryPage(c.env.DB, goalId, c.req.query('member'), c.req.query('before'))])
  return c.json(page)
})

api.get('/goals/:goalId/entries/:entryId', async (c) => {
  const { goalId, entryId } = c.req.param()
  const [, entry] = await Promise.all([memberGoal(c.env.DB, goalId, userId(c)), singleEntry(c.env.DB, goalId, entryId)])
  return c.json(entry ?? notFound())
})

api.put('/goals/:goalId', async (c) => {
  const goal = await openOwnedGoal(c.env.DB, c.req.param('goalId'), userId(c))
  const input = parseGoal(await jsonBody(c))
  const removedIds = input.removedComponentIds
  const db = c.env.DB
  const kept = await db
    .prepare(`SELECT COUNT(*) AS n FROM components WHERE goal_id = ? AND id NOT IN (${removedIds.map(() => '?').join(', ')})`)
    .bind(goal.id, ...removedIds)
    .first<{ n: number }>()
  if (kept?.n !== input.components.filter((comp) => comp.id).length) badRequest('This goal changed while you were editing. Reload and try again.')
  const ids = componentIds(input.components)
  const today = todayIn(goal.timezone)
  const { results: components } = await db.prepare('SELECT id, target, weight FROM components WHERE goal_id = ?').bind(goal.id).all<Pick<Component, 'id' | 'target' | 'weight'>>()
  const edited = { ...input, components: input.components.map((comp, i) => ({ ...comp, id: ids[i] })) }
  const { streak, ...dates } = toGoalSummary(goal)
  const moved = streak && editedStreak(streak, { ...dates, components }, edited, today)
  const row = {
    ...goal, name: input.name, start_date: input.startDate, end_date: input.endDate,
    streaks_from: moved?.from ?? null, streak_shares: moved ? JSON.stringify(moved.shares) : null,
  }
  await db.batch([
    db.prepare('UPDATE goals SET name = ?, start_date = ?, end_date = ?, streaks_from = ?, streak_shares = ? WHERE id = ?')
      .bind(row.name, row.start_date, row.end_date, row.streaks_from, row.streak_shares, goal.id),
    db
      .prepare(`DELETE FROM components WHERE goal_id = ? AND id IN (${removedIds.map(() => '?').join(', ')})`)
      .bind(goal.id, ...removedIds),
    ...input.components.map((comp, position) =>
      comp.id
        ? db
            .prepare(
              `UPDATE components SET name = ?, unit = ?, target = ?, weight = ?, period = COALESCE(?, period), position = ?, relative_to = ?, ratio = ? WHERE id = ? AND goal_id = ?`,
            )
            .bind(comp.name, comp.unit, comp.target, comp.weight, comp.period ?? null, position, relativeId(ids, comp), comp.ratio, comp.id, goal.id)
        : insertComponent(db, goal.id, comp, ids, position),
    ),
    db.prepare(DELETE_EMPTY_ENTRIES_SQL).bind(goal.id),
    ...achievementStatements(db, goal.id),
  ])
  tellGroup(c, goal.group_id, { type: 'all' })
  return c.json(await goalWithEntries(db, row))
})

api.post('/goals/:goalId/entries', async (c) => {
  const goal = await memberGoal(c.env.DB, c.req.param('goalId'), userId(c))
  assertGoalOpen(goal)
  const input = parseEntry(await jsonBody(c))
  await assertUnderDailyLimit(c.env.DB, 'entries', userId(c))
  const date = await loggableDate(c.env.DB, goal, input)
  const id = crypto.randomUUID()
  const mentions = await noteMentions(c.env.DB, goal.group_id, input.note)
  await c.env.DB.batch([c.env.DB.prepare(
    'INSERT INTO entries (id, goal_id, user_id, date, occurred_at, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, goal.id, userId(c), date, input.occurredAt, input.note, Date.now()),
    c.env.DB.prepare(INSERT_AMOUNTS_SQL).bind(id, JSON.stringify(input.amounts)),
    ...(mentions.length ? mentionStatements(c.env.DB, id, goal.group_id, mentions) : []),
    ...achievementStatements(c.env.DB, goal.id),
  ])
  track(c, 'log_created', { activities: input.amounts.length, has_note: !!input.note }, userId(c))
  inBackground(c, notifyContribution(c, goal, id, input.note, mentions))
  await summonForNote(c, goal, id, input.note)
  tellGroup(c, goal.group_id, { type: 'entry', goalId: goal.id, entryId: id })
  return c.json({ id }, 201)
})

api.put('/entries/:entryId', async (c) => {
  const goal = await editableEntry(c.env.DB, c.req.param('entryId'), userId(c))
  const input = parseEntry(await jsonBody(c))
  const date = await loggableDate(c.env.DB, goal, input)
  const [mentions, before] = await Promise.all([
    noteMentions(c.env.DB, goal.group_id, input.note),
    c.env.DB.prepare('SELECT user_id FROM entry_mentions WHERE entry_id = ?').bind(goal.entry_id).all<{ user_id: string }>(),
  ])
  await c.env.DB.batch([c.env.DB.prepare('UPDATE entries SET date = ?, occurred_at = ?, note = ? WHERE id = ?')
    .bind(date, input.occurredAt, input.note, goal.entry_id),
    c.env.DB.prepare(CLEAR_AMOUNTS_SQL).bind(goal.entry_id),
    c.env.DB.prepare(INSERT_AMOUNTS_SQL).bind(goal.entry_id, JSON.stringify(input.amounts)),
    ...mentionStatements(c.env.DB, goal.entry_id, goal.group_id, mentions),
    ...achievementStatements(c.env.DB, goal.id),
  ])
  // An edit tells only the people it newly tags.
  const already = new Set(before.results.map((r) => r.user_id))
  const added = taggedIn(mentions, userId(c)).filter((id) => !already.has(id))
  if (added.length && input.note) inBackground(c, notifyUsers(c.env, 'comments', added, mentionPayload(c, goal, goal.entry_id, input.note)))
  await summonForNote(c, goal, goal.entry_id, input.note)
  tellGroup(c, goal.group_id, { type: 'entry', goalId: goal.id, entryId: goal.entry_id })
  return c.body(null, 204)
})

api.delete('/entries/:entryId', async (c) => {
  const goal = await editableEntry(c.env.DB, c.req.param('entryId'), userId(c))
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM entries WHERE id = ?').bind(goal.entry_id),
    ...achievementStatements(c.env.DB, goal.id),
  ])
  tellGroup(c, goal.group_id, { type: 'entry', goalId: goal.id, entryId: goal.entry_id })
  return c.body(null, 204)
})

api.put(
  '/entries/:entryId/photo',
  bodyLimit({ maxSize: PHOTO_MAX_BYTES, onError: (c) => c.json({ error: 'That photo is too large' }, 413) }),
  async (c) => {
    const entry = await editableEntry(c.env.DB, c.req.param('entryId'), userId(c))
    if (c.req.header('content-type') !== PHOTO_TYPE) throw new HTTPException(415, { message: 'Upload a JPEG image' })
    const image = await c.req.arrayBuffer()
    if (image.byteLength === 0) badRequest('Choose a photo')
    const key = crypto.randomUUID()
    await c.env.PHOTOS.put(key, image, { httpMetadata: { contentType: PHOTO_TYPE } })
    await c.env.DB.batch([
      c.env.DB.prepare(DETACH_PHOTO_SQL).bind(entry.entry_id),
      c.env.DB.prepare(INSERT_PHOTO_SQL).bind(key, entry.entry_id, Date.now()),
    ])
    tellGroup(c, entry.group_id, { type: 'thread', goalId: entry.id, entryId: entry.entry_id })
    return c.body(null, 204)
  },
)

api.delete('/entries/:entryId/photo', async (c) => {
  const entry = await editableEntry(c.env.DB, c.req.param('entryId'), userId(c))
  await c.env.DB.prepare(DETACH_PHOTO_SQL).bind(entry.entry_id).run()
  tellGroup(c, entry.group_id, { type: 'thread', goalId: entry.id, entryId: entry.entry_id })
  return c.body(null, 204)
})

api.get('/photos/:key', async (c) => {
  const key = c.req.param('key')
  if (!(await c.env.DB.prepare(MEMBER_PHOTO_SQL).bind(userId(c), key).first())) notFound()
  const photo = (await c.env.PHOTOS.get(key)) ?? notFound()
  return c.body(photo.body, 200, { 'content-type': PHOTO_TYPE, 'cache-control': 'private, max-age=31536000, immutable' })
})

/**
 * Starts a Commissioner reply when a member tags it in the note of their own log. A note gets one reply:
 * saving it again does not ask twice. The reply is a comment on the entry.
 */
async function summonForNote(c: Context<AppEnv>, goal: GoalAccessRow, entryId: string, note: string | null) {
  if (!note || !mentionsCommissioner(note)) return
  try {
    const group = await c.env.DB.prepare('SELECT session FROM commissioner_groups WHERE group_id = ?').bind(goal.group_id).first<{ session: string }>()
    if (!group) return
    const scope = { groupId: goal.group_id, goalId: goal.id, timezone: goal.timezone, actor: userId(c), session: group.session }
    const id = await startMention(c.env.DB, { entryId }, scope)
    if (id) c.executionCtx.waitUntil(answerMention(c.env, scope, id, { entryId, message: note }))
  } catch {
    // The log is saved either way. A Commissioner failure must not fail it.
  }
}

/** The members a note tags, once each, without whoever wrote it. */
const taggedIn = (mentions: CommentMention[], actorId: string) => [...new Set(mentions.map((m) => m.userId))].filter((id) => id !== actorId)

const mentionPayload = (c: Context<AppEnv>, goal: GoalAccessRow, entryId: string, note: string): PushPayload => ({
  title: `${firstName(c.get('user')!.name)} mentioned you in a log`,
  body: note,
  url: `/g/${goal.group_id}?goal=${goal.id}&entry=${entryId}`,
  tag: `mentions-${entryId}`,
})

async function notifyContribution(c: Context<AppEnv>, goal: GoalAccessRow, entryId: string, note: string | null, mentions: CommentMention[]) {
  const db = c.env.DB
  const [lines, group, members] = await db.batch([
    db.prepare(ENTRY_ACTIVITY_SQL).bind(entryId),
    db.prepare('SELECT name FROM groups WHERE id = ?').bind(goal.group_id),
    db.prepare('SELECT user_id FROM memberships WHERE group_id = ? AND user_id != ?').bind(goal.group_id, userId(c)),
  ])
  const groupName = (group.results[0] as { name: string }).name
  // Someone tagged hears about the tag, not also about the log.
  const tagged = taggedIn(mentions, userId(c))
  if (tagged.length && note) await notifyUsers(c.env, 'comments', tagged, mentionPayload(c, goal, entryId, note))
  await notifyUsers(
    c.env,
    'contributions',
    (members.results as { user_id: string }[]).map((m) => m.user_id).filter((id) => !tagged.includes(id)),
    {
      title: `${firstName(c.get('user')!.name)} logged ${describeActivity(lines.results as ActivityLine[])}`,
      body: note ?? groupName,
      url: `/g/${goal.group_id}?entry=${entryId}`,
      tag: `contribution-${goal.group_id}-${userId(c)}`,
    },
  )
}

type SocialEntryRow = {
  id: string
  user_id: string
  owner_name: string
  photo_key: string | null
  goal_id: string
  timezone: string
  session: string | null
  group_id: string
}

async function memberEntry(db: D1Database, entryId: string, uid: string): Promise<SocialEntryRow> {
  const row = await db
    .prepare(
      `SELECT e.id, e.user_id, u.name AS owner_name, g.id AS group_id, go.id AS goal_id, g.timezone,
        (SELECT key FROM photos WHERE entry_id=e.id) AS photo_key,
        (SELECT session FROM commissioner_groups WHERE group_id=g.id) AS session
       FROM entries e
       JOIN users u ON u.id = e.user_id
       JOIN goals go ON go.id = e.goal_id
       JOIN groups g ON g.id = go.group_id
       JOIN memberships m ON m.group_id = g.id AND m.user_id = ?
       WHERE e.id = ?`,
    )
    .bind(uid, entryId)
    .first<SocialEntryRow>()
  return row ?? notFound()
}

api.get('/entries/:entryId/comments', async (c) => {
  const entry = await memberEntry(c.env.DB, c.req.param('entryId'), userId(c))
  const { results } = await c.env.DB.prepare(`${COMMENTS_SQL} WHERE e.id=? ORDER BY c.created_at`).bind(entry.id).all<CommentRow>()
  return c.json(threads(results).get(entry.id) ?? [])
})

api.post('/entries/:entryId/comments', async (c) => {
  const entry = await memberEntry(c.env.DB, c.req.param('entryId'), userId(c))
  const body = parseComment(await jsonBody(c))
  await assertUnderDailyLimit(c.env.DB, 'comments', userId(c))
  const comment = await createComment(c.env.DB, entry.id, entry.group_id, userId(c), body)
  inBackground(c, notifyComment(c, entry, comment))
  if (entry.session && mentionsCommissioner(body)) {
    const scope = { groupId: entry.group_id, goalId: entry.goal_id, timezone: entry.timezone, actor: userId(c), session: entry.session }
    try {
      const id = await startMention(c.env.DB, { commentId: comment.id }, scope)
      if (id) {
        comment.commissionerStatus = 'pending'
        c.executionCtx.waitUntil(answerMention(c.env, scope, id, {
          entryId: entry.id, message: body, commentId: comment.id, photoKey: entry.photo_key,
        }))
      }
    } catch {
      // A Commissioner failure must never encourage a duplicate human comment.
      comment.commissionerStatus = 'unavailable'
    }
  }
  tellGroup(c, entry.group_id, { type: 'thread', goalId: entry.goal_id, entryId: entry.id })
  return c.json(comment, 201)
})

async function notifyComment(c: Context<AppEnv>, entry: SocialEntryRow, comment: Comment) {
  const actor = c.get('user')!
  const db = c.env.DB
  const [commenters, lines] = await db.batch([
    db.prepare('SELECT DISTINCT user_id FROM comments WHERE entry_id = ? AND user_id NOT IN (?, ?)').bind(entry.id, actor.id, entry.user_id),
    db.prepare(ENTRY_ACTIVITY_SQL).bind(entry.id),
  ])
  const results = commenters.results as { user_id: string }[]
  const mentioned = new Set(comment.mentions?.map(m => m.userId))
  mentioned.delete(actor.id)
  const activity = describeActivity(lines.results as ActivityLine[])
  const payload = (title: string): PushPayload => ({
    title,
    body: comment.body,
    url: `/g/${entry.group_id}?goal=${entry.goal_id}&entry=${entry.id}`,
    tag: `comments-${entry.id}`,
  })
  await Promise.all([
    notifyUsers(c.env, 'comments', [...mentioned], {
      ...payload(`${firstName(actor.name)} mentioned you in a comment`),
      tag: `mentions-${entry.id}`,
    }),
    entry.user_id === actor.id || mentioned.has(entry.user_id)
      ? null
      : notifyUsers(c.env, 'comments', [entry.user_id], payload(`${firstName(actor.name)} commented on your ${activity}`)),
    notifyUsers(
      c.env,
      'comments',
      results.map((r) => r.user_id).filter(id => !mentioned.has(id)),
      payload(`${firstName(actor.name)} commented on ${entry.user_id === actor.id ? 'their' : `${firstName(entry.owner_name)}'s`} ${activity}`),
    ),
  ])
}

api.delete('/comments/:commentId', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT cm.id, cm.user_id, cm.entry_id, go.id AS goal_id, go.group_id, m.role FROM comments cm
     JOIN entries e ON e.id = cm.entry_id
     JOIN goals go ON go.id = e.goal_id
     JOIN groups g ON g.id = go.group_id
     JOIN memberships m ON m.group_id = g.id AND m.user_id = ?
     WHERE cm.id = ?`,
  )
    .bind(userId(c), c.req.param('commentId'))
    .first<{ id: string; user_id: string | null; entry_id: string; goal_id: string; group_id: string; role: Role }>()
  if (!row) notFound()
  // The Commissioner's comments have no author, so only an admin can delete them.
  if (row.user_id !== userId(c) && row.role !== 'admin') forbidden()
  await c.env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(row.id).run()
  tellGroup(c, row.group_id, { type: 'thread', goalId: row.goal_id, entryId: row.entry_id })
  return c.body(null, 204)
})

const MAX_DEVICES_PER_USER = 5

const SINGLE_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v')

function reactionEmoji(c: Context<AppEnv>): string {
  const emoji = normalizeReaction(c.req.param('emoji') ?? '')
  if (!SINGLE_EMOJI.test(emoji)) badRequest('Reactions must be a single emoji')
  return emoji
}

api.put('/entries/:entryId/reactions/:emoji', async (c) => {
  const entry = await memberEntry(c.env.DB, c.req.param('entryId'), userId(c))
  await c.env.DB.prepare('INSERT OR IGNORE INTO reactions (entry_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
    .bind(entry.id, userId(c), reactionEmoji(c), Date.now())
    .run()
  tellGroup(c, entry.group_id, { type: 'thread', goalId: entry.goal_id, entryId: entry.id })
  return c.body(null, 204)
})

api.delete('/entries/:entryId/reactions/:emoji', async (c) => {
  const entry = await memberEntry(c.env.DB, c.req.param('entryId'), userId(c))
  await c.env.DB.prepare('DELETE FROM reactions WHERE entry_id = ? AND user_id = ? AND emoji = ?')
    .bind(entry.id, userId(c), reactionEmoji(c))
    .run()
  tellGroup(c, entry.group_id, { type: 'thread', goalId: entry.goal_id, entryId: entry.id })
  return c.body(null, 204)
})

const DEFAULT_SETTINGS: Omit<NotificationSettings, 'timezone'> = {
  reminders: true,
  reminderMinute: 19 * 60,
  reminderDays: ALL_DAYS_MASK,
  contributions: true,
  comments: true,
}

type SettingsRow = { reminders: number; reminder_minute: number; reminder_days: number; contributions: number; comments: number; timezone: string }

api.get('/notifications', async (c) => {
  const row = await c.env.DB.prepare(
    'SELECT reminders, reminder_minute, reminder_days, contributions, comments, timezone FROM notification_settings WHERE user_id = ?',
  )
    .bind(userId(c))
    .first<SettingsRow>()
  const settings: NotificationSettings = row
    ? {
        reminders: row.reminders === 1,
        reminderMinute: row.reminder_minute,
        reminderDays: row.reminder_days,
        contributions: row.contributions === 1,
        comments: row.comments === 1,
        timezone: row.timezone,
      }
    : { ...DEFAULT_SETTINGS, timezone: 'UTC' }
  return c.json<NotificationConfig>({ settings, vapidPublicKey: c.env.VAPID_PUBLIC_KEY })
})

api.patch('/notifications', async (c) => {
  const { timezone, columns } = parseSettingsChange(await jsonBody(c))
  if (columns.length === 0) badRequest('Nothing to change')
  const db = c.env.DB
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO notification_settings (user_id, timezone) VALUES (?, ?)').bind(userId(c), timezone),
    db
      .prepare(`UPDATE notification_settings SET ${columns.map(([column]) => `${column} = ?`).join(', ')} WHERE user_id = ?`)
      .bind(...columns.map(([, value]) => value), userId(c)),
  ])
  return c.body(null, 204)
})

api.post('/push-subscriptions', async (c) => {
  const sub = parseSubscription(await jsonBody(c))
  const db = c.env.DB
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at`,
      )
      .bind(sub.endpoint, userId(c), sub.keys.p256dh, sub.keys.auth, Date.now()),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ?1 AND endpoint NOT IN
           (SELECT endpoint FROM push_subscriptions WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2)`,
      )
      .bind(userId(c), MAX_DEVICES_PER_USER),
    db
      .prepare(
        'INSERT OR IGNORE INTO notification_settings (user_id, timezone) VALUES (?, ?)',
      )
      .bind(userId(c), sub.timezone),
  ])
  return c.body(null, 204)
})

api.delete('/push-subscriptions', async (c) => {
  const endpoint = parseEndpoint(await jsonBody(c))
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId(c)).run()
  return c.body(null, 204)
})

api.post('/notifications/test', async (c) => {
  const delivered = await notifyUsers(c.env, null, [userId(c)], {
    title: 'Notifications are on',
    body: 'This is how Tally Up will reach you.',
    url: '/settings',
    tag: 'test',
  })
  if (delivered === 0) badRequest('No device accepted the test. Turn notifications off and on again on this device.')
  return c.body(null, 204)
})
