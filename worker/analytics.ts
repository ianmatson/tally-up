import type { Context } from 'hono'
import { resolveRoute } from '$shared/routes'
import type { AppEnv } from './auth'

/**
 * Counts what people do, in PostHog. Sent from here, so no analytics script or cookie reaches anyone's browser.
 * Never pass a name, email, note, photo, group or goal name, or an address with an ID or code in it.
 */
type Events = {
  $pageview: Record<string, string>
  goal_link_opened: { source: string }
  signed_up: { method: 'google' | 'email'; started_from: string }
  group_created: Record<string, never>
  group_joined: Record<string, never>
  goal_created: { days: number; activities: number; from_goal_link: boolean }
  log_created: { activities: number; has_note: boolean }
}

/** Does nothing without a token, or on the dev server. A failure is logged and never reaches the member. */
export function track<Name extends keyof Events>(c: Context<AppEnv>, event: Name, properties: Events[Name], userId?: string) {
  const { POSTHOG_PROJECT_TOKEN: token, POSTHOG_HOST: host } = c.env
  if (!token || import.meta.env.DEV) return
  const sending = fetch(`${host}/i/v0/e/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: token,
      event,
      // Visitors get a new ID each time: views can be counted, but nobody can be followed from page to page.
      distinct_id: userId ?? crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      // The request comes from Cloudflare, so its location would be wrong.
      properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
    }),
  })
    .then((response) => {
      if (!response.ok) console.error('Analytics refused', event, response.status)
    })
    .catch((error) => console.error('Analytics failed', event, error))
  c.executionCtx.waitUntil(sending)
}

/** Browsers say when a person opens a page. Most crawlers do not, and a page loaded ahead of time may never be seen. */
const isPageOpen = (c: Context) =>
  c.req.method === 'GET' && c.req.header('sec-fetch-dest') === 'document' && !c.req.header('sec-purpose')?.includes('prefetch')

const referrer = (c: Context) => URL.parse(c.req.header('referer') ?? '')

const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign']
const MAX_CAMPAIGN_LENGTH = 100

/** A page of the marketing site. */
export function trackSitePage(c: Context<AppEnv>, response: Response) {
  if (!isPageOpen(c) || response.status !== 200 || !response.headers.get('content-type')?.startsWith('text/html')) return
  const url = new URL(c.req.url)
  const campaign = CAMPAIGN_PARAMS.flatMap((name) => {
    const value = url.searchParams.get(name)
    return value ? [[name, value.slice(0, MAX_CAMPAIGN_LENGTH)]] : []
  })
  track(c, '$pageview', {
    $current_url: `${url.origin}${url.pathname}`,
    $host: url.host,
    $pathname: url.pathname,
    $referring_domain: referrer(c)?.host || '$direct',
    ...Object.fromEntries(campaign),
  })
}

const GOOGLE_SIGN_IN_HOST = 'accounts.google.com'

/** Someone opening a "Use this goal" link, with the page of ours it was on or the site it was shared on. */
export function trackGoalLink(c: Context<AppEnv>) {
  const from = referrer(c)
  // Coming back from signing in is the same visit.
  if (!isPageOpen(c) || !c.req.query('activity') || from?.host === GOOGLE_SIGN_IN_HOST) return
  const onSite = from?.origin === new URL(c.req.url).origin && (from.pathname === '/' || resolveRoute(from.pathname).name === 'not-found')
  track(c, 'goal_link_opened', { source: onSite ? from.pathname : from?.host || '$direct' })
}

export const openedFromGoalLink = (c: Context) => !!referrer(c)?.searchParams.has('activity')

/** The kind of page someone was on when they signed up, such as an invite. Never its address. */
export const pageKind = (url: string | undefined) => resolveRoute(URL.parse(url ?? '')?.pathname ?? '/').name
