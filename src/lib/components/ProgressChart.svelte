<script lang="ts" module>
  export type ChartSeries = { id: string; name: string; color: string; values: number[] }
  /** Running totals, or each member's place in the ranking those totals give. */
  export type ChartMode = 'value' | 'rank'
</script>

<script lang="ts">
  import { smoothPath } from '$lib/chart'
  import { formatDate, formatOrdinal } from '$lib/format'
  import { rankSeries } from '$lib/standings'

  let { days, series, reference, format, minScale, label, focusId, highlightId, height = 232, mode = 'value', labelIds = null }: {
    days: string[]
    series: ChartSeries[]
    reference: number[] | null
    format: (n: number) => string
    minScale: number
    label: string
    focusId: string | null
    highlightId: string
    height?: number
    mode?: ChartMode
    /** The lines to name and keep at full strength when there are too many to label them all. */
    labelIds?: string[] | null
  } = $props()

  const PAD = { top: 14, right: 14, bottom: 26 }
  const TICK_CHAR_WIDTH = 6.5
  const TICK_GAP = 14
  const LABEL_GUTTER = 64
  const MAX_DIRECT_LABELS = 4
  const MIN_LABEL_GAP = 13
  const Y_TICKS = 4
  const TOOLTIP_ROWS = 6
  const EVERY_PLACE_UP_TO = 6
  const BACKGROUND_OPACITY = 0.3
  /** Places cross far more often than totals do, so the lines behind the named ones sit further back. */
  const BACKGROUND_OPACITY_PLACES = 0.16

  const clipId = $props.id()
  let width = $state(0)
  let hover = $state<number | null>(null)
  let tooltipWidth = $state(0)

  const crowded = $derived(series.length > MAX_DIRECT_LABELS)
  const named = $derived(crowded ? new Set(labelIds ?? []) : new Set(series.map((s) => s.id)))
  const right = $derived(PAD.right + (named.size ? LABEL_GUTTER : 0))
  const plotHeight = $derived(height - PAD.top - PAD.bottom)
  const last = $derived(days.length - 1)
  const ranking = $derived(mode === 'rank')

  const ranks = $derived(rankSeries(series))
  /** What each line plots: its running total, or its place. */
  const plotted = $derived(series.map((s, i) => ({ ...s, points: ranking ? ranks[i] : s.values, ranks: ranks[i] })))
  const places = $derived(Math.max(2, series.length))

  const leader = $derived(Math.max(minScale, ...series.map((s) => s.values[last])))
  const yStep = $derived(niceStep(leader / Y_TICKS))
  const yMax = $derived(Math.ceil(leader / yStep) * yStep)
  const yTicks = $derived(
    ranking
      ? places <= EVERY_PLACE_UP_TO ? Array.from({ length: places }, (_, i) => i + 1) : [...new Set([1, Math.round((places + 1) / 2), places])]
      : Array.from({ length: Math.round(yMax / yStep) + 1 }, (_, i) => yStep * i),
  )
  const tickLabel = (tick: number) => (ranking ? formatOrdinal(tick) : format(tick))
  const left = $derived(Math.ceil(Math.max(...yTicks.map((t) => tickLabel(t).length)) * TICK_CHAR_WIDTH + TICK_GAP))
  const plotWidth = $derived(Math.max(0, width - left - right))
  const xTicks = $derived([...new Set([0, Math.round(last / 2), last])])

  const x = (i: number) => left + (last === 0 ? plotWidth / 2 : (i / last) * plotWidth)
  // First place sits at the top, so a line that climbs is a member climbing.
  const y = (v: number) => (ranking ? PAD.top + ((v - 1) / (places - 1)) * plotHeight : PAD.top + plotHeight - (v / yMax) * plotHeight)
  const path = (values: number[]) => smoothPath(values.map((v, i) => [x(i), y(v)]))

  const emphasis = (id: string) => (id === focusId ? 2 : named.has(id) ? 1 : 0)
  const ordered = $derived(plotted.toSorted((a, b) => emphasis(a.id) - emphasis(b.id)))
  const opacity = (id: string) => {
    if (focusId !== null) return id === focusId ? 1 : 0.2
    return !crowded || named.has(id) ? 1 : ranking ? BACKGROUND_OPACITY_PLACES : BACKGROUND_OPACITY
  }

  // Labels that would overlap are nudged apart instead of dropped, so every named line keeps its name.
  const endLabels = $derived.by(() => {
    const labels = plotted
      .filter((s) => named.has(s.id))
      .map((s) => ({ id: s.id, name: s.name, y: y(s.points[last]) }))
      .sort((a, b) => a.y - b.y)
    for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + MIN_LABEL_GAP)
    const floor = PAD.top + plotHeight
    for (let i = labels.length - 1; i >= 0; i--) labels[i].y = Math.min(labels[i].y, i === labels.length - 1 ? floor : labels[i + 1].y - MIN_LABEL_GAP)
    return labels
  })

  const index = $derived(Math.min(hover ?? last, last))
  const rankedAt = $derived(plotted.toSorted((a, b) => b.values[index] - a.values[index]))
  const tooltipRows = $derived.by(() => {
    if (rankedAt.length <= TOOLTIP_ROWS) return rankedAt
    const top = rankedAt.slice(0, TOOLTIP_ROWS - 1)
    const highlight = rankedAt.find((s) => s.id === (focusId ?? highlightId))
    return highlight && !top.includes(highlight) ? [...top, highlight] : rankedAt.slice(0, TOOLTIP_ROWS)
  })

  const ariaValueText = $derived(
    `${formatDate(days[index])}: ${rankedAt.map((s) => `${ranking ? `${formatOrdinal(s.ranks[index])} ` : ''}${s.name} ${format(s.values[index])}`).join(', ')}`,
  )

  function niceStep(value: number): number {
    const magnitude = 10 ** Math.floor(Math.log10(value))
    return [1, 2, 5, 10].find((m) => m * magnitude >= value)! * magnitude
  }

  function track(event: PointerEvent & { currentTarget: SVGSVGElement }) {
    const ratio = (event.clientX - event.currentTarget.getBoundingClientRect().left - left) / plotWidth
    hover = last === 0 ? 0 : Math.min(last, Math.max(0, Math.round(ratio * last)))
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowLeft' ? -1 : 1
    hover = Math.min(last, Math.max(0, index + step))
  }
</script>

<div class="relative" bind:clientWidth={width}>
  {#if width > 0}
    <svg
      width={width}
      height={height}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={index}
      aria-valuetext={ariaValueText}
      tabindex="0"
      class="block touch-pan-y rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      onpointermove={track}
      onpointerdown={track}
      onpointerleave={(e) => e.pointerType === 'mouse' && (hover = null)}
      onkeydown={onKeydown}
      onblur={() => (hover = null)}
    >
      {#each yTicks as tick (tick)}
        <line x1={left} x2={left + plotWidth} y1={y(tick)} y2={y(tick)} stroke="var(--border)" stroke-width="1" />
        <text x={left - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-muted-foreground text-[11px] tabular">{tickLabel(tick)}</text>
      {/each}
      {#each xTicks as i (i)}
        <text
          x={x(i)}
          y={height - 6}
          text-anchor={i === 0 && last > 0 ? 'start' : i === last && last > 0 ? 'end' : 'middle'}
          class="fill-muted-foreground text-[11px]">{formatDate(days[i])}</text
        >
      {/each}

      <clipPath id={clipId}>
        <rect x={left} y={PAD.top} width={plotWidth} height={plotHeight} />
      </clipPath>

      {#if reference && !ranking}
        <path d={path(reference)} clip-path="url(#{clipId})" fill="none" stroke="var(--muted-foreground)" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7" />
      {/if}

      {#each ordered as s (s.id)}
        {@const strong = s.id === focusId || (focusId === null && s.id === highlightId)}
        <g opacity={opacity(s.id)} class="transition-opacity duration-200">
          <path
            d={path(s.points)}
            fill="none"
            stroke={s.color}
            stroke-width={strong ? 3 : crowded && !named.has(s.id) ? (ranking ? 1 : 1.5) : 2}
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          {#if !crowded || named.has(s.id) || s.id === focusId}
            <circle cx={x(last)} cy={y(s.points[last])} r="4" fill={s.color} stroke="var(--card)" stroke-width="2" />
          {/if}
        </g>
      {/each}

      {#each endLabels as l (l.id)}
        <text x={x(last) + 10} y={l.y} dy="0.32em" class="fill-foreground text-[12px] font-medium">{l.name}</text>
      {/each}

      {#if hover !== null}
        <line x1={x(index)} x2={x(index)} y1={PAD.top} y2={PAD.top + plotHeight} stroke="var(--foreground)" stroke-width="1" opacity="0.35" />
        {#each tooltipRows as s (s.id)}
          <circle cx={x(index)} cy={y(s.points[index])} r="4" fill={s.color} stroke="var(--card)" stroke-width="2" />
        {/each}
      {/if}
    </svg>

    {#if hover !== null}
      {@const gap = 12}
      {@const preferred = x(index) > width / 2 ? x(index) - tooltipWidth - gap : x(index) + gap}
      <div
        class="pointer-events-none absolute top-2 z-10 min-w-40 rounded-xl bg-popover px-3 py-2 text-sm shadow-[0_8px_24px_rgb(0_0_0/0.14)] ring-1 ring-border"
        style="left: {Math.min(Math.max(left + 4, preferred), width - tooltipWidth)}px"
        bind:clientWidth={tooltipWidth}
        role="status"
      >
        <div class="mb-1 text-xs text-muted-foreground">{formatDate(days[index])}</div>
        {#each tooltipRows as row (row.id)}
          <div class="flex items-center gap-2 py-0.5">
            {#if ranking}<span class="tabular w-7 shrink-0 text-xs text-muted-foreground">{formatOrdinal(row.ranks[index])}</span>{/if}
            <span class="h-0.5 w-3 shrink-0 rounded-full" style="background: {row.color}"></span>
            <span class="tabular font-semibold">{format(row.values[index])}</span>
            <span class="truncate text-muted-foreground">{row.name}</span>
          </div>
        {/each}
        {#if rankedAt.length > tooltipRows.length}
          <div class="pt-0.5 text-xs text-muted-foreground">and {rankedAt.length - tooltipRows.length} more</div>
        {/if}
        {#if reference && !ranking}
          <div class="mt-1 flex items-center gap-2 border-t pt-1 text-xs text-muted-foreground">
            <span class="h-0 w-3 shrink-0 border-t-[1.5px] border-dashed border-muted-foreground"></span>
            <span class="tabular">{format(reference[index])}</span> even share
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>
