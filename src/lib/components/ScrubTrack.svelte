<script lang="ts" module>
  /** One member's place on a bar; `value` is a fraction of the bar's target. `color` is null for the viewer. */
  export type TrackStanding = { id: string; name: string; value: number; display: string; color: string | null }
</script>

<script lang="ts">
  import HatchTrack, { type TrackMarker, trackScale } from '$lib/components/HatchTrack.svelte'
  import { OTHER_COLOR } from '$lib/member-colors'
  import { cn } from '$lib/utils'

  const WINDOW = 5
  const TIE = 1e-9

  let { value, expected = null, expectedLabel, title, standings }: {
    value: number
    expected?: number | null
    expectedLabel?: string
    title: string
    standings: TrackStanding[]
  } = $props()

  let focusId = $state<string | null>(null)
  let width = $state(0)
  let popoverWidth = $state(0)

  const ranked = $derived.by(() => {
    const sorted = standings.toSorted((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    const ranks: number[] = []
    sorted.forEach((s, i) => ranks.push(i > 0 && Math.abs(s.value - sorted[i - 1].value) < TIE ? ranks[i - 1] : i + 1))
    return sorted.map((s, i) => ({ ...s, rank: ranks[i] }))
  })
  // Everyone else with a chart color gets a tick; your own position is the bar's fill.
  const markers = $derived<TrackMarker[]>(
    standings
      .filter((s) => s.color && s.color !== OTHER_COLOR && s.value > 0)
      .map((s) => ({ id: s.id, color: s.color!, value: s.value, label: `${s.name} ${s.display}` })),
  )
  const scale = $derived(trackScale(value, markers))
  const x = (fraction: number) => Math.min(1, Math.max(0, fraction / scale)) * width

  const focusIndex = $derived(ranked.findIndex((s) => s.id === focusId))
  const focused = $derived(focusIndex >= 0 ? ranked[focusIndex] : null)
  const rows = $derived.by(() => {
    if (focusIndex < 0) return []
    const start = Math.max(0, Math.min(focusIndex - Math.floor(WINDOW / 2), ranked.length - WINDOW))
    return ranked.slice(start, start + WINDOW)
  })
  const popoverLeft = $derived(focused ? Math.max(0, Math.min(width - popoverWidth, x(focused.value) - popoverWidth / 2)) : 0)

  function scrub(event: PointerEvent & { currentTarget: HTMLElement }) {
    const pointer = event.clientX - event.currentTarget.getBoundingClientRect().left
    let nearest = ranked[0]
    for (const s of ranked) if (Math.abs(x(s.value) - pointer) < Math.abs(x(nearest.value) - pointer)) nearest = s
    focusId = nearest?.id ?? null
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    // Right moves toward the end of the bar, which is up the ranking.
    const step = event.key === 'ArrowRight' ? -1 : 1
    const from = focusIndex < 0 ? ranked.length : focusIndex
    focusId = ranked[Math.min(ranked.length - 1, Math.max(0, from + step))]?.id ?? null
  }
</script>

<div class="relative" bind:clientWidth={width}>
  <div
    class="-my-2 cursor-pointer touch-pan-y rounded-full py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    role="slider"
    tabindex="0"
    aria-label="{title} ranking"
    aria-valuemin={1}
    aria-valuemax={ranked.length}
    aria-valuenow={focused?.rank ?? 1}
    aria-valuetext={focused ? `${focused.rank}. ${focused.name}, ${focused.display}` : 'Use arrow keys to see the ranking'}
    onpointerdown={scrub}
    onpointermove={scrub}
    onpointerleave={(e) => e.pointerType === 'mouse' && (focusId = null)}
    onpointercancel={() => (focusId = null)}
    onkeydown={onKeydown}
    onblur={() => (focusId = null)}
  >
    <HatchTrack {value} {expected} {expectedLabel} {markers} {focusId} label="Your {title.toLowerCase()} progress" size="sm" />
  </div>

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
            <span class="tabular w-4 text-xs text-muted-foreground">{row.rank}</span>
            {#if row.color}
              <span class="h-3 w-[3px] shrink-0 rounded-full" style="background: {row.color}" aria-hidden="true"></span>
            {:else}
              <span class="h-2 w-3 shrink-0 rounded-full bg-foreground" aria-hidden="true"></span>
            {/if}
            <span class="min-w-0 flex-1 truncate">{row.name}</span>
            <span class="tabular shrink-0 pl-3">{row.display}</span>
          </li>
        {/each}
      </ol>
    </div>
  {/if}
</div>
