// Seeds the local dev database with a group, a multi-activity goal and two weeks of entries, using the real API.
// Needs `npm run dev` running. Usage: npm run dev:seed [-- http://localhost:5173]

const BASE = process.argv[2] ?? 'http://localhost:5173'
const GROUP_NAME = 'Dev crew'
const ADMIN = 'alice'
const MEMBERS = ['bob', 'cara', 'dan']
const DAY_MS = 86_400_000
const PAST_DAYS = 13
const GOAL_DAYS = 30
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const COMPONENTS = [
  // "1 mile = 40 reps of Pushups", "1 minute = 15 reps of Pushups".
  { name: 'Pushups', unit: 'reps', target: 3000, relativeTo: null, ratio: null, period: 'day', typical: 60 },
  { name: 'Running', unit: 'miles', target: 60, relativeTo: 0, ratio: 40, period: 'week', typical: 2.5 },
  { name: 'Plank', unit: 'minutes', target: 120, relativeTo: 0, ratio: 15, period: 'day', typical: 4 },
]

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
  if (!res.ok) throw new Error(`${session.name} ${method} ${path}: ${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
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
  name: 'Winter push',
  startDate: localDate(now - PAST_DAYS * DAY_MS),
  endDate: localDate(now + (GOAL_DAYS - PAST_DAYS - 1) * DAY_MS),
  components: COMPONENTS.map(({ typical: _, ...c }) => c),
  removedComponentIds: [],
})
const { inviteCode } = await call<{ inviteCode: string }>(admin, 'GET', `/groups/${groupId}`)
const goal = await call<{ components: { id: string; name: string }[] }>(admin, 'GET', `/goals/${goalId}`)
const ids = new Map(goal.components.map((c) => [c.name, c.id]))

const members = [admin]
for (const name of MEMBERS) {
  const session = await login(name)
  await call(session, 'POST', `/invites/${inviteCode}`)
  members.push(session)
}

let entries = 0
for (const [index, session] of members.entries()) {
  const effort = 1.4 - index * 0.25
  for (let daysAgo = PAST_DAYS; daysAgo >= 0; daysAgo--) {
    if (random() < 0.25) continue
    const amounts = COMPONENTS.filter(() => random() < 0.6).map((c) => ({
      componentId: ids.get(c.name)!,
      amount: Math.max(1, Math.round(c.typical * effort * (0.5 + random()) * 10) / 10),
    }))
    if (!amounts.length) continue
    await call(session, 'POST', `/goals/${goalId}/entries`, { amounts, occurredAt: now - daysAgo * DAY_MS - 60_000, note: null })
    entries++
  }
}

console.log(`Seeded "${GROUP_NAME}" with ${members.length} members and ${entries} entries.`)
console.log(`Sign in: ${BASE}/auth/dev?as=${ADMIN}&next=/g/${groupId}`)
