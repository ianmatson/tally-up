import { flushSync } from 'svelte'
import { isStandalone } from './install.svelte'
import { prefersReducedMotion } from './motion'

/** Movement before we decide whether a touch is a horizontal swipe or a vertical scroll. */
const AXIS_LOCK_PX = 10
/** The swipe must be this many times wider than it is tall, so vertical scrolling never switches tabs. */
const HORIZONTAL_RATIO = 1.5
/** Release past this share of the width, or flick faster than FLICK_SPEED, to switch tabs. */
const COMMIT_FRACTION = 0.25
const FLICK_MIN_PX = 40
const FLICK_SPEED = 0.4 // px per ms
/** How far the page follows the finger when there is no tab in that direction. */
const RUBBER_BAND = 0.2
const EXIT_MS = 160
const ENTER_MS = 300
const SETTLE_MS = 220
const ENTER_OFFSET = 0.3
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'
/** In a browser tab, leave the screen edges to the browser's own back and forward gestures. */
const EDGE_GUARD_PX = isStandalone ? 0 : 24
/** Charts scrub on horizontal drags and inputs move their caret, so swipes that start on them stay with them. */
const IGNORE = '[role="slider"], input, textarea, select, [contenteditable], [data-no-swipe]'

export type SwipeDirection = 1 | -1

function scrollsSideways(target: Element | null, stop: Element): boolean {
  for (let el = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

/**
 * Drags the page sideways with the finger and switches tabs on release.
 * Direction 1 is a swipe left (the next tab), -1 a swipe right (the previous tab).
 */
export function swipeNavigation({ canSwipe, onSwipe }: { canSwipe: (direction: SwipeDirection) => boolean; onSwipe: (direction: SwipeDirection) => void }) {
  return (node: HTMLElement) => {
    let start: { x: number; y: number; time: number } | null = null
    let axis: 'x' | 'y' | null = null
    let offset = 0
    let busy = false

    const directionOf = (dx: number): SwipeDirection => (dx < 0 ? 1 : -1)
    const setOffset = (px: number) => {
      offset = px
      node.style.transform = px ? `translate3d(${px}px, 0, 0)` : ''
    }

    const settle = () => {
      const from = offset
      setOffset(0)
      if (from && !prefersReducedMotion()) node.animate([{ transform: `translate3d(${from}px, 0, 0)` }, { transform: 'none' }], { duration: SETTLE_MS, easing: EASE_OUT })
    }

    async function commit(direction: SwipeDirection) {
      busy = true
      const width = node.clientWidth
      const from = offset
      setOffset(0)
      if (!prefersReducedMotion()) {
        const exit = node.animate(
          [{ transform: `translate3d(${from}px, 0, 0)`, opacity: 1 }, { transform: `translate3d(${-direction * width * 0.6}px, 0, 0)`, opacity: 0 }],
          { duration: EXIT_MS, easing: 'ease-in', fill: 'forwards' },
        )
        await exit.finished.catch(() => {})
        flushSync(() => onSwipe(direction))
        node.animate(
          [{ transform: `translate3d(${direction * width * ENTER_OFFSET}px, 0, 0)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: ENTER_MS, easing: EASE_OUT },
        )
        exit.cancel()
      } else {
        onSwipe(direction)
      }
      busy = false
    }

    const onStart = (event: TouchEvent) => {
      start = null
      axis = null
      if (busy || event.touches.length !== 1) return
      const { clientX: x, clientY: y } = event.touches[0]
      const target = event.target instanceof Element ? event.target : null
      if (x < EDGE_GUARD_PX || x > window.innerWidth - EDGE_GUARD_PX) return
      if (target?.closest(IGNORE) || scrollsSideways(target, node)) return
      start = { x, y, time: event.timeStamp }
    }

    const onMove = (event: TouchEvent) => {
      if (!start || axis === 'y') return
      const { clientX, clientY } = event.touches[0]
      const dx = clientX - start.x
      const dy = clientY - start.y
      if (!axis) {
        if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return
        axis = Math.abs(dx) >= Math.abs(dy) * HORIZONTAL_RATIO ? 'x' : 'y'
        if (axis === 'y') return
      }
      if (prefersReducedMotion()) return
      setOffset(canSwipe(directionOf(dx)) ? dx : dx * RUBBER_BAND)
    }

    const onEnd = (event: TouchEvent) => {
      if (!start) return
      const dx = event.changedTouches[0].clientX - start.x
      const elapsed = Math.max(1, event.timeStamp - start.time)
      const wasSwipe = axis === 'x'
      start = null
      axis = null
      if (!wasSwipe) return
      const direction = directionOf(dx)
      const far = Math.abs(dx) >= node.clientWidth * COMMIT_FRACTION
      const flick = Math.abs(dx) >= FLICK_MIN_PX && Math.abs(dx) / elapsed >= FLICK_SPEED
      if ((far || flick) && canSwipe(direction)) commit(direction)
      else settle()
    }

    const onCancel = () => {
      start = null
      axis = null
      settle()
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: true })
    node.addEventListener('touchend', onEnd, { passive: true })
    node.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onCancel)
      node.style.transform = ''
    }
  }
}
