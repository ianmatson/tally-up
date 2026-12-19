<script lang="ts" module>
  /** One member's part of a bar; `value` is a fraction of the bar's target. */
  export type TrackSegment = { id: string; name: string; value: number; display: string; color: string }
</script>

<script lang="ts">
  import { cn } from '$lib/utils'

  const WINDOW = 5

  let { segments, expected = null, expectedLabel = 'Where the group should be today', title }: {
    /** Stacked left to right in the order given. */
    segments: TrackSegment[]
    expected?: number | null
    expectedLabel?: string
    title: string
  } = $props()

  let focusId = $state<string | null>(null)
  let width = $state(0)
  let popoverWidth = $state(0)

  const shown = $derived(segments.filter((s) => s.value > 0))
  const total = $derived(shown.reduce((sum, s) => sum + s.value, 0))
  // Past the target the bar stretches to fit, so the target stays a visible line inside it.
  const scale = $derived(Math.max(1, total))
  const percent = (n: number) => Math.min(100, Math.max(0, (n / scale) * 100))
  const placed = $derived.by(() => {
    let start = 0
    return shown.map((s) => {
      const left = start
      start += s.value
      return { ...s, left }
    })
  })

  const focusIndex = $derived(placed.findIndex((s) => s.id === focusId))
  const focused = $derived(focusIndex >= 0 ? placed[focusIndex] : null)
  const rows = $derived.by(() => {
    if (focusIndex < 0) return []
    const start = Math.max(0, Math.min(focusIndex - Math.floor(WINDOW / 2), placed.length - WINDOW))
    return placed.slice(start, start + WINDOW)
  })
  const focusX = $derived(focused ? (percent(focused.left + focused.value / 2) / 100) * width : 0)
  const popoverLeft = $derived(Math.max(0, Math.min(width - popoverWidth, focusX - popoverWidth / 2)))

  function scrub(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (!placed.length || !width) return
    const at = ((event.clientX - event.currentTarget.getBoundingClientRect().left) / width) * scale
    // Past the filled part, the last segment is the nearest one.
    focusId = (placed.find((s) => at < s.left + s.value) ?? placed[placed.length - 1]).id
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 1 : -1
    const from = focusIndex < 0 ? (step > 0 ? -1 : placed.length) : focusIndex
    focusId = placed[Math.min(placed.length - 1, Math.max(0, from + step))]?.id ?? null
  }
</script>

<div class="relative" bind:clientWidth={width}>
  <div
    class="-my-2 cursor-pointer touch-pan-y rounded-full py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    role="slider"
    tabindex="0"
    aria-label="{title} by member"
    aria-valuemin={1}
    aria-valuemax={Math.max(1, placed.length)}
    aria-valuenow={focusIndex + 1 || 1}
    aria-valuetext={focused ? `${focused.name}, ${focused.display}` : placed.length ? 'Use arrow keys to see each member' : 'Nothing logged yet'}
    onpointerdown={scrub}
    onpointermove={scrub}
    onpointerleave={(e) => e.pointerType === 'mouse' && (focusId = null)}
    onpointercancel={() => (focusId = null)}
    onkeydown={onKeydown}
    onblur={() => (focusId = null)}
  >
    <div class="relative h-2.5 w-full overflow-hidden rounded-full border border-hatch">
      <!-- The hatching is the work still to do, so it stops at the target. -->
      <div class="hatched absolute inset-y-0 left-0" style="width: {percent(1)}%"></div>
      {#each placed as segment, i (segment.id)}
        <div
          class={cn('stack-segment absolute inset-y-0 transition-[left,width,opacity] duration-500 ease-out-quint', focused && focused.id !== segment.id && 'opacity-40')}
          style="left: {percent(segment.left)}%; width: {percent(segment.value)}%; background: {segment.color}; {i > 0 ? 'box-shadow: -1px 0 0 var(--card)' : ''}"
        ></div>
      {/each}
      {#if expected !== null && expected > 0 && expected < 1 && total < 1}
        <div
          class="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground shadow-[0_0_0_1.5px_var(--card)]"
          style="left: {percent(expected)}%"
          title={expectedLabel}
        ></div>
      {/if}
      {#if scale > 1}
        <div class="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground shadow-[0_0_0_1.5px_var(--card)]" style="left: {percent(1)}%" title="Target"></div>
      {/if}
    </div>
  </div>
  <span class="sr-only">{placed.map((s) => `${s.name} ${s.display}`).join(', ')}</span>

  {#if focused}
    <div
      class="pointer-events-none absolute bottom-full z-20 mb-2 min-w-44 rounded-xl bg-popover px-3 py-2 text-sm shadow-[0_8px_24px_rgb(0_0_0/0.14)] ring-1 ring-border"
      style="left: {popoverLeft}px"
      bind:clientWidth={popoverWidth}
      role="status"
    >
      <div class="mb-1 text-xs text-muted-foreground">{title}</div>
      <ol class="flex flex-col gap-0.5">
        {#each rows as row (row.id)}
          <li class={cn('-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5', row.id === focused.id && 'bg-accent font-medium')}>
            <span class="size-2.5 shrink-0 rounded-[3px]" style="background: {row.color}" aria-hidden="true"></span>
            <span class="min-w-0 flex-1 truncate">{row.name}</span>
            <span class="tabular shrink-0 pl-3">{row.display}</span>
          </li>
        {/each}
      </ol>
    </div>
  {/if}
</div>

<style>
  @starting-style {
    .stack-segment {
      width: 0 !important;
      left: 0 !important;
    }
  }
</style>
