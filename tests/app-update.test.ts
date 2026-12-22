import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { versionOf, watchForUpdates } from '../src/lib/app-update'

const page = (build: string) =>
  `<script>if (!source.startsWith(location.origin + '/assets/')) return</script>
  <script type="module" crossorigin src="/assets/index-${build}.js"></script><link rel="stylesheet" href="/assets/index-${build}.css">`

let served: string
let dialog: boolean
let saving: boolean
let stored: Map<string, string>
let reload: ReturnType<typeof vi.fn>
let listeners: Record<string, (event: unknown) => void>
let doc: { hidden: boolean; head: { innerHTML: string } }

beforeEach(() => {
  vi.useFakeTimers()
  served = page('old')
  dialog = saving = false
  stored = new Map()
  reload = vi.fn()
  listeners = {}
  doc = {
    hidden: false,
    head: { innerHTML: page('old') },
    querySelector: () => (dialog ? {} : null),
    addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
  } as never
  vi.stubGlobal('document', doc)
  vi.stubGlobal('location', { reload })
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(served)))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)
const start = async () => {
  const changePage = watchForUpdates(() => saving)
  await settle()
  return changePage
}
const comeBack = async () => {
  listeners.visibilitychange({})
  await settle()
}
const type = () => listeners.input({ target: { closest: () => ({}) } })

it('identifies a version by its built files', () => {
  expect(versionOf(page('a'))).toBe('/assets/index-a.css /assets/index-a.js')
  expect(versionOf('<h1>Sign in to Wi-Fi</h1>')).toBe('')
})

it('leaves the current version alone', async () => {
  const changePage = await start()
  await comeBack()
  expect(changePage()).toBe(false)
  expect(reload).not.toHaveBeenCalled()
})

it('reloads an old copy as soon as it opens', async () => {
  served = page('new')
  await start()
  expect(reload).toHaveBeenCalledOnce()
})

it('reloads on coming back', async () => {
  await start()
  served = page('new')
  await comeBack()
  expect(reload).toHaveBeenCalledOnce()
})

it('does not bounce between versions while a deploy rolls out', async () => {
  served = page('new')
  await start()
  // The reload got the new version, but the check after it is answered with the old one.
  doc.head.innerHTML = page('new')
  served = page('old')
  await start()
  await comeBack()
  expect(reload).toHaveBeenCalledOnce()
})

it('tries again after the cooldown when a reload got the old version', async () => {
  served = page('new')
  await start()
  const changePage = await start()
  expect(changePage()).toBe(false)
  expect(reload).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(2 * 60_000)
  await comeBack()
  expect(reload).toHaveBeenCalledTimes(2)
})

it.each([
  ['a dialog is open', () => (dialog = true)],
  ['a form has been touched', () => type()],
])('waits for a page change when %s', async (_name, interrupt) => {
  const changePage = await start()
  served = page('new')
  interrupt()
  await comeBack()
  expect(reload).not.toHaveBeenCalled()
  expect(changePage()).toBe(true)
})

it('never interrupts a save', async () => {
  const changePage = await start()
  served = page('new')
  saving = true
  await comeBack()
  expect(changePage()).toBe(false)
  saving = false
  expect(changePage()).toBe(true)
})

it('does not reload a page in use, only its next page change', async () => {
  const changePage = await start()
  served = page('new')
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(reload).not.toHaveBeenCalled()
  expect(changePage()).toBe(true)
})

it('does not reload after a slow check', async () => {
  const changePage = await start()
  vi.mocked(fetch).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(new Response(page('new'))), 5000)))
  await comeBack()
  await vi.advanceTimersByTimeAsync(5000)
  expect(reload).not.toHaveBeenCalled()
  expect(changePage()).toBe(true)
})

it('ignores failures and pages that are not the app', async () => {
  const changePage = await start()
  served = '<h1>Sign in to Wi-Fi</h1>'
  await comeBack()
  vi.mocked(fetch).mockRejectedValue(new Error('offline'))
  await comeBack()
  expect(changePage()).toBe(false)
  expect(reload).not.toHaveBeenCalled()
})
