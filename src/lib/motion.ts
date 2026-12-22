import { tick } from 'svelte'
import { cubicOut } from 'svelte/easing'
import { slide } from 'svelte/transition'

const EXPAND_MS = 240
export const MOVE_MS = 200
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

export const prefersReducedMotion = () => reducedMotion.matches

/** Eases a container from its height before `change` to its height after, for content that swaps in place instead of mounting. */
export async function resize(node: HTMLElement | undefined, change: () => void) {
  if (!node || prefersReducedMotion()) return change()
  const from = node.offsetHeight
  change()
  await tick()
  const to = node.offsetHeight
  if (from === to) return
  node.animate(
    { height: [`${from}px`, `${to}px`], overflow: ['clip', 'clip'] },
    { duration: EXPAND_MS, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' },
  )
}

export const expand = (node: Element) => slide(node, { duration: prefersReducedMotion() ? 0 : EXPAND_MS, easing: cubicOut })

/** Drops an entrance animation once it has played, so moving the element within its list does not play it again. */
export function playOnce(node: Element) {
  const done = () => node.classList.remove('draw-line', 'appear')
  node.addEventListener('animationend', done, { once: true })
  return () => node.removeEventListener('animationend', done)
}
