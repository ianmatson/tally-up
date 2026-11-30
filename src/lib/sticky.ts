/** Clears the sticky app header, with a little breathing room. */
const TOP_PX = 80
/** Clears the floating bottom nav. */
const BOTTOM_PX = 96

/**
 * Keeps a side column in view while the page scrolls. A column that fits the window sticks just below the header;
 * a taller one scrolls with the page until its bottom is visible above the nav, then sticks there, so none of it
 * is ever out of reach. Only takes effect where the column is `position: sticky`.
 */
export function stickyColumn(node: HTMLElement) {
  const update = () => {
    node.style.top = `${Math.min(TOP_PX, window.innerHeight - node.offsetHeight - BOTTOM_PX)}px`
  }
  const observer = new ResizeObserver(update)
  observer.observe(node)
  window.addEventListener('resize', update)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', update)
    node.style.top = ''
  }
}
