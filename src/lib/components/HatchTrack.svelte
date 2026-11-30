<script lang="ts" module>
  export type TrackMarker = { id: string; value: number; color: string; label: string }

  /** When someone is past the target, the bar stretches to fit them instead of piling everyone at the end. */
  export const trackScale = (value: number, markers: TrackMarker[]) =>
    Math.max(1, ...(markers.length ? [value, ...markers.map((m) => m.value)] : []))
</script>

<script lang="ts">
  import { cn } from '$lib/utils'

  let { value, expected = null, expectedLabel = 'Where the group should be today', markers = [], focusId = null, label, size = 'md' }: {
    value: number
    expected?: number | null
    expectedLabel?: string
    /** Other members' positions, drawn as colored ticks that stand out above and below the bar. */
    markers?: TrackMarker[]
    /** A marker to emphasize, e.g. while scrubbing. */
    focusId?: string | null
    label: string
    size?: 'sm' | 'md'
  } = $props()

  const scale = $derived(trackScale(value, markers))
  const percent = (n: number) => Math.min(100, Math.max(0, (n / scale) * 100))
  const done = $derived(value >= 1)
</script>

<div class="relative">
  <div
    class={cn('relative w-full overflow-hidden rounded-full border border-hatch', size === 'md' ? 'h-3.5' : 'h-2')}
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(Math.min(1, Math.max(0, value)) * 100)}
  >
    <!-- The hatching is the work still to do, so it stops at the target; past it the track is plain. -->
    <div class="hatched absolute inset-y-0 left-0" style="width: {percent(1)}%"></div>
    <div
      class={cn('track-fill absolute inset-0 rounded-full transition-transform duration-700 ease-out-quint', done ? 'bg-highlight' : 'bg-foreground')}
      style="transform: translateX({percent(value) - 100}%)"
    ></div>
    {#if expected !== null && expected > 0 && expected < 1 && !done}
      <div
        class="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground shadow-[0_0_0_1.5px_var(--card)]"
        style="left: {percent(expected)}%"
        title={expectedLabel}
      ></div>
    {/if}
    {#if scale > 1}
      <!-- Fill past the target is extra, so it is dimmed: the change in shade marks the target even under the fill. -->
      {#if done}
        <div class="absolute inset-y-0 rounded-r-full bg-black/20 dark:bg-card/50" style="left: {percent(1)}%; width: calc({percent(value) - percent(1)}% + 1px)"></div>
      {/if}
      <div class={cn('absolute inset-y-0 w-0.5 -translate-x-1/2', done ? 'bg-highlight-foreground/70 dark:bg-card' : 'bg-foreground')} style="left: {percent(1)}%"></div>
    {/if}
  </div>
  {#each markers as marker (marker.id)}
    <span
      class={cn(
        'track-marker pointer-events-none absolute -translate-x-1/2 rounded-full shadow-[0_0_0_1.5px_var(--card)] transition-[left,width,top,bottom] duration-300 ease-out-quint',
        marker.id === focusId ? 'z-10 -inset-y-1.5 w-[5px]' : '-inset-y-1 w-[3px]',
      )}
      style="left: clamp(1.5px, {percent(marker.value)}%, calc(100% - 1.5px)); background: {marker.color}"
      aria-hidden="true"
    ></span>
  {/each}
  {#if markers.length}<span class="sr-only">{markers.map((m) => m.label).join(', ')}</span>{/if}
</div>

<style>
  @starting-style {
    .track-fill {
      transform: translateX(-100%) !important;
    }
    .track-marker {
      left: 1.5px !important;
    }
  }
</style>
