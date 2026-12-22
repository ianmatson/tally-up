import { TURNSTILE_SITE_KEY } from '$shared/turnstile'

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const NOT_LOADED = 'Could not load the sign-in check. A content blocker may be stopping it. Reload and try again, or continue with Google.'
const NOT_PASSED = 'Could not check that you are a person. Try again, or continue with Google.'

type Turnstile = {
  render(container: HTMLElement, options: Record<string, unknown>): string
  execute(id: string): void
  reset(id: string): void
  remove(id: string): void
}

let loading: Promise<Turnstile> | null = null

function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.onload = () => resolve((window as Window & { turnstile?: Turnstile }).turnstile!)
    script.onerror = () => {
      loading = null
      script.remove()
      reject(new Error(NOT_LOADED))
    }
    document.head.append(script)
  })
  return loading
}

export type HumanCheck = { token(): Promise<string | undefined>; remove(): void }

/** Cloudflare's bot check. It stays out of sight unless it needs a tap, which then shows in `container`. */
export function humanCheck(container: HTMLElement): HumanCheck {
  // The dev server has no secret to check a token against.
  if (import.meta.env.DEV) return { token: async () => undefined, remove() {} }

  let waiting: { resolve(token: string): void; reject(error: Error): void } | null = null
  const fail = () => {
    waiting?.reject(new Error(NOT_PASSED))
    return true
  }
  const widget = loadTurnstile().then((turnstile) => {
    const id = turnstile.render(container, {
      sitekey: TURNSTILE_SITE_KEY,
      execution: 'execute',
      appearance: 'interaction-only',
      size: 'flexible',
      callback: (token: string) => waiting?.resolve(token),
      'error-callback': fail,
      'timeout-callback': fail,
    })
    return { turnstile, id }
  })
  widget.catch(() => {})

  return {
    // A token works once, so every email sent needs a new one.
    async token() {
      const { turnstile, id } = await widget
      return new Promise<string>((resolve, reject) => {
        waiting = { resolve, reject }
        turnstile.reset(id)
        turnstile.execute(id)
      })
    },
    remove() {
      widget.then(({ turnstile, id }) => turnstile.remove(id)).catch(() => {})
    },
  }
}
