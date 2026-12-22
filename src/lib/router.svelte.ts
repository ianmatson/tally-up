import { tick } from 'svelte'
import { resolveRoute } from '$shared/routes'
import { pageScroller, pageScrollTop, scrollPageTo } from './page-scroll'

class Router {
  url = $state(new URL(window.location.href))
}

export const router = new Router()

/** Where each history entry was scrolled to. The browser only restores the document's scroll, not the app shell's. */
const positions = new Map<number, number>()
let entry: number = history.state?.entry ?? 0

let needsFullLoad = () => false

/** Sets a check, made on every page change, for whether to load the page from the server instead of switching in place. */
export function setFullLoadCheck(check: () => boolean) {
  needsFullLoad = check
}

export function navigate(to: string, { replace = false } = {}) {
  const target = new URL(to, window.location.href)
  if (target.pathname !== window.location.pathname && needsFullLoad()) {
    return window.location[replace ? 'replace' : 'assign'](target.href)
  }
  positions.set(entry, pageScrollTop())
  if (!replace) entry = Math.random()
  history[replace ? 'replaceState' : 'pushState']({ entry }, '', to)
  router.url = new URL(window.location.href)
  const anchor = window.location.hash && document.getElementById(window.location.hash.slice(1))
  if (!anchor) return scrollPageTo(0)
  anchor.scrollIntoView({ behavior: 'smooth' })
  anchor.focus({ preventScroll: true })
}

window.addEventListener('popstate', async () => {
  if (window.location.pathname !== router.url.pathname && needsFullLoad()) return window.location.reload()
  positions.set(entry, pageScrollTop())
  entry = history.state?.entry ?? 0
  router.url = new URL(window.location.href)
  await tick()
  if (pageScroller()) scrollPageTo(positions.get(entry) ?? 0)
})

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const anchor = (event.target as Element | null)?.closest('a')
  if (!anchor || anchor.target || anchor.hasAttribute('download') || anchor.origin !== window.location.origin) return
  if (resolveRoute(anchor.pathname).name === 'not-found') return
  event.preventDefault()
  navigate(anchor.pathname + anchor.search + anchor.hash)
})
