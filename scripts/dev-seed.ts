// Seeds the local dev database with a group, a goal and entries, using the real API.
// Needs `npm run dev` running. Usage: npm run dev:seed [-- <scenario>] [-- http://localhost:5173]
// Scenarios: crew (default), four, large, solo, finished, streaks.

import { execFileSync } from 'node:child_process'

type SeedComponent = { name: string; unit: string; target: number; relativeTo: number | null; ratio: number | null; period: string; typical: number }
type Scenario = {
  group: string
  goal: string
  members: string[]
  /** Days of history before today, and the goal's whole length. A goal shorter than its history has already ended. */
  pastDays: number
  goalDays: number
  components: SeedComponent[]
  /** Turns streaks on, and has each member log everything for this many days up to yesterday. */
  streaks?: number[]
}

const args = process.argv.slice(2)
const BASE = args.find((a) => a.startsWith('http')) ?? 'http://localhost:5173'
const SCENARIO = args.find((a) => !a.startsWith('http')) ?? 'crew'
const ADMIN = 'alice'
const DAY_MS = 86_400_000
const RATE_WINDOW_MS = 61_000
// Stays under the write limit: one entry per logged day, with room for joining the group.
const MAX_ENTRIES_PER_MEMBER = 26
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const CREW: SeedComponent[] = [
  // "1 mile = 40 reps of Pushups", "1 minute = 15 reps of Pushups".
  { name: 'Pushups', unit: 'reps', target: 3000, relativeTo: null, ratio: null, period: 'day', typical: 60 },
  { name: 'Running', unit: 'miles', target: 60, relativeTo: 0, ratio: 40, period: 'week', typical: 2.5 },
  { name: 'Plank', unit: 'minutes', target: 120, relativeTo: 0, ratio: 15, period: 'day', typical: 4 },
]

// Twenty activities (the limit) on every schedule, with long names, long units and decimal amounts.
const MANY: [name: string, unit: string, typical: number, period: string][] = [
  ['Pushups', 'reps', 40, 'day'], ['Running', 'miles', 2, 'week'], ['Plank', 'minutes', 3, 'day'], ['Squats', 'reps', 50, 'day'],
  ['Pull-ups', 'reps', 8, 'day'], ['Cycling', 'km', 9, 'week'], ['Stretching', 'min', 10, 'day'], ['Sit-ups', 'reps', 40, 'day'],
  ['Walking lunges with a twist', 'reps', 30, 'day'], ['Burpees', 'reps', 15, 'day'], ['Walk', 'km', 3, 'week'], ['Swim', 'meters', 300, 'month'],
  ['Yoga', 'sessions', 0.5, 'week'], ['Rowing', 'km', 2, 'month'], ['Dips', 'reps', 20, 'day'], ['Stairs', 'floors climbed', 10, 'day'],
  ['Skipping', 'min', 5, 'day'], ['Mobility', 'min', 6, 'day'], ['Meditation', 'min', 8, 'day'], ['Kettlebell swings', 'reps', 30, 'day'],
]

const SCENARIOS: Record<string, Scenario> = {
  crew: { group: 'Dev crew', goal: 'Winter push', members: ['bob', 'cara', 'dan'], pastDays: 13, goalDays: 30, components: CREW },
  // Four activities are the most a phone fits side by side, so this is where column labels are tightest.
  four: {
    group: 'Four crew', goal: 'December challenge', members: ['bob', 'cara', 'dan', 'priya', 'marcus'], pastDays: 13, goalDays: 30,
    components: [
      { name: 'Pushups', unit: 'reps', target: 9000, relativeTo: null, ratio: null, period: 'day', typical: 60 },
      { name: 'Situps', unit: 'reps', target: 9000, relativeTo: 0, ratio: 1, period: 'day', typical: 60 },
      { name: 'Squats', unit: 'reps', target: 9000, relativeTo: 0, ratio: 1, period: 'day', typical: 70 },
      { name: 'Running', unit: 'miles', target: 150, relativeTo: 0, ratio: 60, period: 'week', typical: 1.2 },
    ],
  },
  large: {
    group: 'Big crew', goal: 'Hundred day grind', pastDays: 40, goalDays: 100,
    members: Array.from({ length: 29 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`),
    components: MANY.map(([name, unit, typical, period], i) => ({
      name, unit, typical, period, target: Math.round(typical * 30 * 100 * 0.45), relativeTo: i ? 0 : null, ratio: i ? MANY[0][2] / typical : null,
    })),
  },
  solo: { group: 'Solo', goal: 'Just me', members: [], pastDays: 4, goalDays: 10, components: [{ ...CREW[1], target: 20, relativeTo: null, ratio: null }] },
  streaks: {
    group: 'Streak crew', goal: 'Every single day', members: ['bob', 'cara', 'dan'], pastDays: 13, goalDays: 30, streaks: [13, 6, 3, 1],
    components: [
      { name: 'Pushups', unit: 'reps', target: 3000, relativeTo: null, ratio: null, period: 'day', typical: 40 },
      { name: 'Running', unit: 'miles', target: 60, relativeTo: 0, ratio: 40, period: 'week', typical: 1.5 },
    ],
  },
  finished: { group: 'Finished crew', goal: 'Autumn sprint', members: ['bob', 'cara'], pastDays: 17, goalDays: 14, components: CREW.slice(0, 2).map((c) => ({ ...c, target: c.target / 4 })) },
}

const scenario = SCENARIOS[SCENARIO]
if (!scenario) throw new Error(`Unknown scenario "${SCENARIO}". Choose one of: ${Object.keys(SCENARIOS).join(', ')}`)
const { group: GROUP_NAME, members: MEMBERS, pastDays: PAST_DAYS, goalDays: GOAL_DAYS, components: COMPONENTS } = scenario

type Session = { name: string; cookie: string }

async function login(name: string): Promise<Session> {
  const res = await fetch(`${BASE}/auth/dev?as=${name}`, { redirect: 'manual' })
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('session='))?.split(';')[0]
  if (!cookie) throw new Error(`Dev login failed for ${name} (${res.status}). Is \`npm run dev\` running at ${BASE}?`)
  return { name, cookie }
}

async function call<T>(session: Session, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { cookie: session.cookie, origin: BASE, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 429) {
    // The API allows 30 writes a minute per user. Wait out the window instead of failing halfway through.
    console.log(`Rate limited as ${session.name}; waiting a minute…`)
    await new Promise((resolve) => setTimeout(resolve, RATE_WINDOW_MS))
    return call(session, method, path, body)
  }
  if (!res.ok) throw new Error(`${session.name} ${method} ${path}: ${res.status} ${await res.text()}`)
  return (res.status === 204 ? undefined : res.json()) as Promise<T>
}

const localDate = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(ms)

// Deterministic so reseeding gives the same picture.
let state = 7
const random = () => (state = (state * 16807) % 2147483647) / 2147483647

const admin = await login(ADMIN)
const existing = (await call<{ id: string; name: string }[]>(admin, 'GET', '/groups')).find((g) => g.name === GROUP_NAME)
if (existing) {
  console.log(`"${GROUP_NAME}" already exists. Delete .wrangler/state and rerun the migrations for a fresh seed.`)
  console.log(`Sign in: ${BASE}/auth/dev?as=${ADMIN}&next=/g/${existing.id}`)
  process.exit(0)
}

const now = Date.now()
const { id: groupId } = await call<{ id: string }>(admin, 'POST', '/groups', { name: GROUP_NAME, timezone: TIMEZONE })
const { id: goalId } = await call<{ id: string }>(admin, 'POST', `/groups/${groupId}/goals`, {
  name: scenario.goal,
  startDate: localDate(now - PAST_DAYS * DAY_MS),
  endDate: localDate(now + (GOAL_DAYS - PAST_DAYS - 1) * DAY_MS),
  components: COMPONENTS.map(({ typical: _, ...c }) => c),
  removedComponentIds: [],
})
const { inviteCode } = await call<{ inviteCode: string }>(admin, 'GET', `/groups/${groupId}`)
const goal = await call<{ components: { id: string; name: string }[] }>(admin, 'GET', `/goals/${goalId}/totals`)
const ids = new Map(goal.components.map((c) => [c.name, c.id]))

const members = [admin]
for (const name of MEMBERS) {
  const session = await login(name)
  await call(session, 'POST', `/invites/${inviteCode}`)
  members.push(session)
}

let entries = 0
for (const [index, session] of members.entries()) {
  const effort = 1.4 - (index % 4) * 0.25
  const lastDay = Math.max(0, PAST_DAYS - GOAL_DAYS + 1)
  const firstDay = PAST_DAYS
  const logDays: number[] = []
  for (let daysAgo = firstDay; daysAgo >= lastDay; daysAgo--) {
    if (random() >= 0.25) logDays.push(daysAgo)
  }
  while (logDays.length > MAX_ENTRIES_PER_MEMBER) logDays.splice(Math.floor(random() * logDays.length), 1)
  const steady = scenario.streaks?.[index]
  if (steady) logDays.splice(0, Infinity, ...Array.from({ length: steady }, (_, i) => steady - i))
  for (const daysAgo of logDays) {
    const amounts = COMPONENTS.filter(() => steady || random() < 0.6).map((c) => ({
      componentId: ids.get(c.name)!,
      amount: steady ? c.typical : Math.max(1, Math.round(c.typical * effort * (0.5 + random()) * 10) / 10),
    }))
    if (!amounts.length) continue
    await call(session, 'POST', `/goals/${goalId}/entries`, { amounts, occurredAt: now - daysAgo * DAY_MS - 60_000, note: null })
    entries++
  }
}

if (scenario.streaks) {
  await call(admin, 'PUT', `/groups/${groupId}/streaks`, { enabled: true })
  // Streaks start from nothing when they are turned on, so move that back to the first day of the goal.
  const sql = `UPDATE goals SET streaks_from = start_date WHERE id = '${goalId}'; DELETE FROM streak_targets WHERE goal_id = '${goalId}';
    UPDATE memberships SET joined_at = ${now - 30 * DAY_MS} WHERE group_id = '${groupId}'`
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'workout-together', '--local', '--command', sql], { stdio: 'ignore' })
}

console.log(`Seeded "${GROUP_NAME}" with ${members.length} members and ${entries} entries.`)
console.log(`Sign in: ${BASE}/auth/dev?as=${ADMIN}&next=/g/${groupId}/you`)
