/**
 * Signed-in pages scroll inside the app shell instead of the document. iOS loses track of viewport-pinned elements
 * when a scrolled document changes height, which left the header and bottom nav stranded mid-screen.
 */
let scroller: HTMLElement | null = null
let shells = 0

/** The app shell's scroll container, or null on pages that scroll the document. */
export const pageScroller = () => scroller
export const pageScrollTop = () => (scroller ? scroller.scrollTop : window.scrollY)
export const scrollPageTo = (top: number) => (scroller ?? window).scrollTo(0, top)

export function registerScroller(node: HTMLElement) {
  scroller = node
  // Keys only scroll the focused scroller, and the document no longer scrolls.
  if (document.activeElement === document.body) node.focus({ preventScroll: true })
  return () => {
    if (scroller === node) scroller = null
  }
}

/** Stops the document scrolling while a shell is mounted. Counted, because one shell can mount before the last unmounts. */
export function lockDocument() {
  shells++
  document.documentElement.classList.add('app-shell')
  window.scrollTo(0, 0)
  return () => {
    if (--shells === 0) document.documentElement.classList.remove('app-shell')
  }
}
