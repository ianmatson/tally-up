import { Hono } from 'hono'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openedFromGoalLink, pageKind, track, trackGoalLink, trackSitePage } from '../worker/analytics'
import type { AppEnv } from '../worker/auth'

const ORIGIN = 'https://tally.ianm.app'
const sent = vi.fn(async (_url: string, _init: { body: string }) => new Response())
const app = new Hono<AppEnv>()
app.get('/new', (c) => (trackGoalLink(c), c.text(String(openedFromGoalLink(c)))))
app.get('/log', (c) => (track(c, 'log_created', { activities: 1, has_note: false }, 'user-1'), c.text('ok')))
app.get('*', (c) => {
  const page = c.html('page', c.req.path === '/missing' ? 404 : 200) as Response
  trackSitePage(c, page)
  return page
})

async function open(path: string, headers: Record<string, string> = {}, token = 'phc_test') {
  await app.request(ORIGIN + path, { headers: { 'sec-fetch-dest': 'document', ...headers } }, { POSTHOG_PROJECT_TOKEN: token, POSTHOG_HOST: 'https://posthog.test' }, { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext)
  return sent.mock.calls.map(([, init]) => JSON.parse(init.body))
}

beforeEach(() => {
  vi.stubEnv('DEV', false)
  vi.stubGlobal('fetch', sent)
  sent.mockClear()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('counts a page opened by a person, without its other parameters or the full referring address', async () => {
  const [event] = await open('/goals/pushups?utm_source=reddit&email=a@b.c', { referer: 'https://www.google.com/search?q=secret' })
  expect(event).toMatchObject({ api_key: 'phc_test', event: '$pageview', properties: { $pathname: '/goals/pushups', $current_url: `${ORIGIN}/goals/pushups`, $referring_domain: 'www.google.com', utm_source: 'reddit', $process_person_profile: false } })
  expect(JSON.stringify(event)).not.toMatch(/a@b\.c|secret/)
})

it('gives a visitor a new ID on every page', async () => {
  await open('/a')
  const [first, second] = await open('/b')
  expect(first.distinct_id).not.toBe(second.distinct_id)
})

it('skips crawlers, pages loaded ahead of time, missing pages, and everything without a token', async () => {
  await open('/a', { 'sec-fetch-dest': '' })
  await open('/a', { 'sec-purpose': 'prefetch;prerender' })
  await open('/missing')
  expect(await open('/a', {}, '')).toEqual([])
})

it('credits a goal link to the page of ours it was on, but never names a private page', async () => {
  const link = '/new?name=Secret&days=30&activity=Pushups|reps|100|day|1'
  await open(link, { referer: `${ORIGIN}/goals/pushups` })
  await open(link, { referer: `${ORIGIN}/join/private-code` })
  await open(link)
  await open(link, { referer: 'https://accounts.google.com/' })
  const events = await open('/new')
  expect(events.map((e) => e.properties.source)).toEqual(['/goals/pushups', 'tally.ianm.app', '$direct'])
  expect(JSON.stringify(events)).not.toMatch(/Secret|private-code/)
})

it('records what a member does under their account number', async () => {
  expect((await open('/log'))[0]).toMatchObject({ event: 'log_created', distinct_id: 'user-1' })
})

it('names the kind of page someone signed up on, not its address', () => {
  expect([`${ORIGIN}/join/abc`, `${ORIGIN}/new?activity=x`, `${ORIGIN}/`, undefined].map(pageKind)).toEqual(['join', 'new-goal', 'home', 'home'])
})
