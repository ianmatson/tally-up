import { badRequest } from './validate'

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const TIMEOUT_MS = 5_000
const FAILED = 'Could not check that you are a person. Try again, or continue with Google.'

/** Rejects a request that did not pass the Turnstile check. Local development has no secret and skips it. */
export async function assertHuman(env: Env, token: string | null, ip: string | undefined) {
  if (!env.TURNSTILE_SECRET_KEY) {
    if (!import.meta.env.DEV) console.warn('TURNSTILE_SECRET_KEY is not set, so sign-in emails are not checked for bots')
    return
  }
  if (!token) badRequest(FAILED)
  const response = await fetch(VERIFY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => null)
  const result = response && (await response.json<{ success?: boolean }>().catch(() => null))
  if (!result?.success) badRequest(FAILED)
}
