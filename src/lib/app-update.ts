/** Always the app, where / is the marketing site for anyone signed out. */
const APP_SHELL_PATH = '/sign-in'
const CHECK_EVERY_MS = 10 * 60_000
/** Past this, someone who came back is already using the page, so the reload waits for the next page change. */
const RELOAD_WITHIN_MS = 3000
/** The old and new versions are served in turns for about a minute after a deploy, so a reload can land on either. */
const RELOAD_COOLDOWN_MS = 2 * 60_000
const STORAGE_KEY = 'tally-up:updated-at'
const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"], dialog[open]'
const FORM_CONTROL = 'form, input, textarea, select'

/** The built files a page loads. Their names change with their contents, so together they identify a version. */
export const versionOf = (html: string) =>
  [...new Set(Array.from(html.matchAll(/"(\/assets\/[^"]+\.(?:js|css))"/g), (match) => match[1]))].sort().join(' ')

/**
 * Moves pages that were left open, or brought back by the browser, on to the latest deployed version. They reload when
 * the app opens or is returned to, or on the next page change if that could lose something.
 *
 * Returns a function to call when changing page, which says whether that should load from the server.
 */
export function watchForUpdates(isSaving: () => boolean): () => boolean {
  const running = versionOf(document.head.innerHTML)
  // The dev server has no built files, and updates itself.
  if (!running) return () => false

  let latest = running
  let edited = false

  /** Spaces reloads out, so a page that keeps getting an old copy tries again later instead of looping. */
  function claimReload() {
    if (latest === running || isSaving()) return false
    try {
      const sinceLast = Math.abs(Date.now() - Number(sessionStorage.getItem(STORAGE_KEY)))
      if (sinceLast < RELOAD_COOLDOWN_MS) return false
      sessionStorage.setItem(STORAGE_KEY, String(Date.now()))
      return true
    } catch {
      return false
    }
  }

  async function check() {
    try {
      const response = await fetch(APP_SHELL_PATH, { cache: 'no-cache' })
      // Anything without built files is not the app, such as a Wi-Fi sign-in page.
      if (response.ok) latest = versionOf(await response.text()) || latest
    } catch {
      // Offline. The next check will do.
    }
  }

  async function checkOnReturn() {
    const returnedAt = Date.now()
    await check()
    if (document.hidden || Date.now() - returnedAt > RELOAD_WITHIN_MS) return
    if (!edited && !document.querySelector(OPEN_DIALOG) && claimReload()) location.reload()
  }

  const onEdit = (event: Event) => {
    if ((event.target as Element | null)?.closest?.(FORM_CONTROL)) edited = true
  }
  for (const type of ['input', 'click']) document.addEventListener(type, onEdit, true)
  document.addEventListener('visibilitychange', () => document.hidden || checkOnReturn())
  setInterval(() => document.hidden || check(), CHECK_EVERY_MS)
  checkOnReturn()

  return () => {
    edited = false
    return claimReload()
  }
}
