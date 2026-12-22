<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GoalDetail } from '$shared/api'
  import { addDays } from '$shared/dates'
  import { formatAmount } from '$shared/units'
  import CountUp from '$lib/components/CountUp.svelte'
  import HatchTrack from '$lib/components/HatchTrack.svelte'
  import PillTabs from '$lib/components/PillTabs.svelte'
  import TallyGlyph from '$lib/components/TallyGlyph.svelte'
  import { dayWord, formatDate, formatNumber, formatPercent, formatShare, roundDays } from '$lib/format'
  import { smoothPath } from '$lib/chart'
  import { OTHER_COLOR, PALETTE_SIZE } from '$lib/member-colors'
  import { componentShares, dailyComponentTotals, dailyGroupProgress, type GoalProgress } from '$lib/progress'
  import { expand } from '$lib/motion'
  import { cn } from '$lib/utils'

  let { goal, progress, daysToStart, breakdown = true }: {
    goal: GoalDetail
    progress: GoalProgress
    daysToStart: number
    /** The recap includes its own breakdown. */
    breakdown?: boolean
  } = $props()

  const COMPACT_HEIGHT = 176
  const WIDE_HEIGHT = 224
  const WIDE_FROM = 560
  const PAD = { top: 10, right: 6, bottom: 24, left: 40 }
  const Y_TICKS = [0, 0.5, 1]
  const TOOLTIP_ROWS = 4
  const VIEW_KEY = 'tally-up:goal-chart-view'
  type View = 'overall' | 'activity'
  const VIEW_OPTIONS: { value: View; label: string }[] = [
    { value: 'overall', label: 'Overall' },
    { value: 'activity', label: 'By activity' },
  ]

  function readView(): View {
    try {
      return localStorage.getItem(VIEW_KEY) === 'activity' ? 'activity' : 'overall'
    } catch {
      return 'overall'
    }
  }

  let width = $state(0)
  let tooltipWidth = $state(0)
  let hover = $state<number | null>(null)
  let showBreakdown = $state(false)
  let view = $state<View>(readView())
  let focusId = $state<string | null>(null)
  $effect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {}
  })

  const totals = $derived(dailyComponentTotals(goal, progress.today))
  const values = $derived(dailyGroupProgress(goal, progress.today, totals))
  const canSplit = $derived(goal.components.length > 1 && values.length > 0)
  const split = $derived(canSplit && view === 'activity')
  // Colors follow the activity's place in the goal, so they stay put as progress changes.
  const series = $derived(
    goal.components.map((component, i) => {
      const amounts = totals.get(component.id)!
      return {
        id: component.id,
        component,
        color: i < PALETTE_SIZE ? `var(--series-${i + 1})` : OTHER_COLOR,
        amounts,
        fractions: amounts.map((amount) => amount / component.target),
      }
    }),
  )
  const drawn = $derived(series.toSorted((a, b) => Number(a.id === focusId) - Number(b.id === focusId)))
  const shares = $derived(componentShares(goal.components))
  const overall = $derived(Math.min(1, progress.overallFraction))
  const height = $derived(width >= WIDE_FROM ? WIDE_HEIGHT : COMPACT_HEIGHT)
  const plotHeight = $derived(height - PAD.top - PAD.bottom)
  const plotWidth = $derived(Math.max(0, width - PAD.left - PAD.right))
  const lastIndex = $derived(values.length - 1)
  const index = $derived(hover ?? lastIndex)
  const dayEnd = (i: number) => (i === lastIndex && progress.phase === 'active' ? progress.elapsedFraction * progress.totalDays : i + 1)
  const now = $derived(values.length ? dayEnd(lastIndex) : 0)
  const rate = $derived(now > 0 ? values[lastIndex] / now : 0)
  const projected = $derived(!goal.archived && progress.phase === 'active' && !progress.complete && rate > 0 ? rate * progress.totalDays : null)
  const finishDay = $derived(rate > 0 ? Math.min(progress.totalDays, 1 / rate) : progress.totalDays)

  // The straight line from nothing to done: above it the group is ahead, below it behind.
  const pace = $derived(!split && progress.phase !== 'upcoming' && values.length > 0)

  const x = (day: number) => PAD.left + (day / progress.totalDays) * plotWidth
  const y = (fraction: number) => PAD.top + plotHeight - Math.min(1, fraction) * plotHeight
  const path = (fractions: number[]) => smoothPath([[x(0), y(0)], ...fractions.map((v, i): [number, number] => [x(dayEnd(i)), y(v)])])
  const line = $derived(path(values))
  const area = $derived(values.length ? `${line}L${x(dayEnd(lastIndex)).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z` : '')

  const status = $derived.by(() => {
    if (progress.complete) return { label: 'Goal complete', ahead: true }
    if (goal.archived) return { label: 'Archived', ahead: false }
    if (progress.phase === 'upcoming') return { label: `Starts in ${daysToStart} ${dayWord(daysToStart)}`, ahead: true }
    if (progress.phase === 'finished') return { label: 'Goal ended', ahead: false }
    const days = roundDays(progress.daysAhead)
    return { label: `${formatNumber(days)} ${dayWord(days)} ${progress.daysAhead >= 0 ? 'ahead of' : 'behind'} pace`, ahead: progress.daysAhead >= 0 }
  })

  /** How much a running total grew on one day. */
  const gain = (row: number[], i: number) => row[i] - (i > 0 ? row[i - 1] : 0)
  const formatGain = (n: number) => `+${formatShare(Math.max(0, n))}`
  const todayGain = $derived(progress.phase === 'active' && !goal.archived && values.length ? gain(values, lastIndex) : null)

  const rankedAt = $derived(series.toSorted((a, b) => b.fractions[index] - a.fractions[index]))
  const tooltipRows = $derived.by(() => {
    if (rankedAt.length <= TOOLTIP_ROWS) return rankedAt
    const top = rankedAt.slice(0, TOOLTIP_ROWS - 1)
    const focused = rankedAt.find((s) => s.id === focusId)
    return focused && !top.includes(focused) ? [...top, focused] : rankedAt.slice(0, TOOLTIP_ROWS)
  })

  const valueText = $derived.by(() => {
    if (!values.length) return ''
    const day = formatDate(addDays(goal.startDate, index))
    if (split) return `${day}: ${rankedAt.map((s) => `${s.component.name} ${formatPercent(s.fractions[index])}`).join(', ')}`
    return `${day}: ${formatShare(values[index])} complete, ${formatGain(gain(values, index))} that day`
  })

  const chartRole = $derived(
    values.length
      ? {
          role: 'slider',
          tabindex: 0,
          'aria-label': split ? 'Progress on each activity by day' : 'Group progress by day',
          'aria-valuemin': 0,
          'aria-valuemax': lastIndex,
          'aria-valuenow': index,
          'aria-valuetext': valueText,
        }
      : { role: 'img', 'aria-label': 'Group progress chart. No progress yet.' },
  )

  function track(event: PointerEvent & { currentTarget: SVGSVGElement }) {
    if (lastIndex < 0) return
    const ratio = (event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left) / plotWidth
    const day = ratio * progress.totalDays
    hover = values.reduce((nearest, _, i) => (Math.abs(dayEnd(i) - day) < Math.abs(dayEnd(nearest) - day) ? i : nearest), 0)
  }

  function onKeydown(event: KeyboardEvent) {
    if (lastIndex < 0 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    hover = Math.min(lastIndex, Math.max(0, index + (event.key === 'ArrowLeft' ? -1 : 1)))
  }
</script>

<section class="rise-in rounded-card bg-card shadow-card p-4 sm:p-5" aria-label="Group goal">
  <div class="flex items-start justify-between gap-3">
    <div>
      <h2 class="text-[0.8rem] text-muted-foreground">Group goal</h2>
      <div class="mt-1 flex items-center gap-2 text-[2.6rem] leading-none font-semibold tracking-[-0.04em] sm:text-5xl">
        <CountUp value={overall} format={formatPercent} />
        {#if progress.complete}<TallyGlyph class="size-8" draw />{/if}
      </div>
    </div>
    {#if canSplit}<PillTabs bind:value={view} options={VIEW_OPTIONS} label="Chart view" />{/if}
  </div>
  <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
    <span class={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', status.ahead ? 'bg-highlight text-highlight-foreground' : 'bg-secondary')}>
      {status.label}
    </span>
    {#if todayGain !== null}
      <span class="text-xs text-muted-foreground"><span class="tabular font-medium text-foreground">{formatGain(todayGain)}</span> today</span>
    {/if}
  </div>

  <div class="relative mt-4" bind:clientWidth={width}>
    {#if width > 0}
      <svg
        {width}
        {height}
        {...chartRole}
        class="block touch-pan-y overflow-visible rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onpointermove={track}
        onpointerdown={track}
        onpointerleave={(e) => e.pointerType === 'mouse' && (hover = null)}
        onpointercancel={() => (hover = null)}
        onkeydown={onKeydown}
        onblur={() => (hover = null)}
      >
        <defs>
          <linearGradient id="goal-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stop-color="var(--highlight)" stop-opacity="var(--chart-area-opacity)" />
            <stop offset="100%" stop-color="var(--highlight)" stop-opacity="0" />
          </linearGradient>
        </defs>

        {#each Y_TICKS as tick (tick)}
          <line x1={PAD.left} x2={PAD.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke="var(--border)" stroke-width="1" />
          <text x={PAD.left - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-muted-foreground text-[11px] tabular">{formatPercent(tick)}</text>
        {/each}
        <text x={PAD.left} y={height - 6} class="fill-muted-foreground text-[11px]">{formatDate(goal.startDate)}</text>
        {#if goal.endDate !== goal.startDate}
          <text x={PAD.left + plotWidth} y={height - 6} text-anchor="end" class="fill-muted-foreground text-[11px]">{formatDate(goal.endDate)}</text>
        {/if}

        {#if pace}
          <line x1={x(0)} y1={y(0)} x2={x(progress.totalDays)} y2={y(1)} stroke="var(--muted-foreground)" stroke-width="1.5" stroke-dasharray="4 5" opacity="0.6" />
        {/if}
        {#if projected !== null && !split}
          <line x1={x(now)} y1={y(values[lastIndex])} x2={x(finishDay)} y2={y(rate * finishDay)} stroke="var(--foreground)" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round" />
          <circle cx={x(finishDay)} cy={y(rate * finishDay)} r="3.5" fill="var(--card)" stroke="var(--foreground)" stroke-width="2" />
        {/if}

        {#if split}
          {#each drawn as s (s.id)}
            {@const dimmed = focusId !== null && s.id !== focusId}
            <g opacity={dimmed ? 0.2 : 1} class="transition-opacity duration-200">
              <path d={path(s.fractions)} pathLength="1" fill="none" stroke={s.color} stroke-width={s.id === focusId ? 3 : 2} stroke-linejoin="round" stroke-linecap="round" class="goal-line" />
              <circle cx={x(dayEnd(index))} cy={y(s.fractions[index])} r="4" fill={s.color} stroke="var(--card)" stroke-width="2" />
            </g>
          {/each}
        {:else if values.length}
          <path d={area} fill="url(#goal-area)" class="goal-area" />
          <path d={line} pathLength="1" fill="none" stroke="var(--foreground)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" class="goal-line" />
          <circle cx={x(dayEnd(index))} cy={y(values[index])} r="5" fill="var(--highlight)" stroke="var(--foreground)" stroke-width="2" />
        {/if}

        {#if hover !== null}
          <line x1={x(dayEnd(index))} x2={x(dayEnd(index))} y1={PAD.top} y2={PAD.top + plotHeight} stroke="var(--foreground)" stroke-width="1" opacity="0.3" />
        {/if}
      </svg>

      {#if hover !== null}
        {@const at = x(dayEnd(index))}
        {@const preferred = at > width / 2 ? at - tooltipWidth - 12 : at + 12}
        <div
          class="pointer-events-none absolute top-0 z-10 w-max max-w-full rounded-xl bg-popover px-3 py-2 text-sm shadow-float ring-1 ring-border"
          style="left: {Math.max(0, Math.min(preferred, width - tooltipWidth))}px"
          bind:clientWidth={tooltipWidth}
          role="status"
        >
          <div class="text-xs text-muted-foreground">{formatDate(addDays(goal.startDate, index))}</div>
          {#if split}
            <div class="mt-1 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-0.5">
              {#each tooltipRows as row (row.id)}
                {@const added = gain(row.amounts, index)}
                <span class="h-0.5 w-3 rounded-full" style="background: {row.color}"></span>
                <span class="truncate text-muted-foreground">{row.component.name}</span>
                <span class="tabular text-right font-semibold">{formatPercent(row.fractions[index])}</span>
                <span class="tabular text-right text-xs text-muted-foreground">{added > 0 ? `+${formatAmount(added, row.component.unit)}` : ''}</span>
              {/each}
            </div>
            {#if rankedAt.length > tooltipRows.length}
              <div class="pt-1 text-xs text-muted-foreground">and {rankedAt.length - tooltipRows.length} more</div>
            {/if}
            <div class="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
              Goal <span class="tabular font-medium text-foreground">{formatShare(values[index])}</span> · {formatGain(gain(values, index))} that day
            </div>
          {:else}
            {@const lead = values[index] - dayEnd(index) / progress.totalDays}
            <div class="tabular font-semibold">{formatShare(values[index])} complete</div>
            <div class="tabular text-xs text-muted-foreground">{formatGain(gain(values, index))} that day</div>
            <div class="tabular text-xs text-muted-foreground">{formatShare(Math.abs(lead))} {lead >= 0 ? 'ahead of' : 'behind'} even pace</div>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
  {#if split}
    <ul class="-mx-2 mt-1 flex flex-wrap text-xs" aria-label="Activities. Select one to highlight its line.">
      {#each series.slice(0, PALETTE_SIZE) as s (s.id)}
        <li>
          <button
            type="button"
            aria-pressed={focusId === s.id}
            class={cn(
              'flex items-center gap-1.5 rounded-full px-2 py-1.5 transition-colors hover:bg-accent',
              focusId === s.id ? 'bg-secondary font-medium' : 'text-muted-foreground',
            )}
            onclick={() => (focusId = focusId === s.id ? null : s.id)}
          >
            <span class="h-0.5 w-3 shrink-0 rounded-full" style="background: {s.color}" aria-hidden="true"></span>{s.component.name}
          </button>
        </li>
      {/each}
      {#if series.length > PALETTE_SIZE}
        <li class="flex items-center gap-1.5 px-2 py-1.5 text-muted-foreground">
          <span class="h-0.5 w-3 shrink-0 rounded-full" style="background: {OTHER_COLOR}" aria-hidden="true"></span>{series.length - PALETTE_SIZE} more
        </li>
      {/if}
    </ul>
  {:else if pace}
    <p class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span class="flex items-center gap-2"><span class="w-3 border-t-[1.5px] border-dashed border-muted-foreground"></span>Even pace</span>
      {#if projected !== null}
        <span class="flex items-center gap-2">
          <span class="w-3 border-t-2 border-dotted border-foreground"></span>
          {projected >= 1 ? `On track to finish ${formatDate(addDays(goal.startDate, Math.ceil(finishDay) - 1))}` : `On track for ${formatPercent(Math.floor(projected * 100) / 100)}`}
        </span>
      {/if}
    </p>
  {/if}

  {#if breakdown}
    <button
      type="button"
      class="-mx-2 mt-3 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-2 text-sm font-medium transition-colors hover:bg-accent"
      aria-expanded={showBreakdown}
      onclick={() => (showBreakdown = !showBreakdown)}
    >
      Breakdown by activity
      <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', showBreakdown && 'rotate-180')} />
    </button>
    {#if showBreakdown}
      <ul class="flex flex-col gap-4 pt-2" transition:expand>
        {#each progress.components as item (item.component.id)}
          {@const done = item.total >= item.component.target}
          <li class="flex flex-col gap-2">
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span><span class="font-medium">{item.component.name}</span> <span class="text-xs text-muted-foreground">· {formatShare(shares.get(item.component.id) ?? 0)} of goal</span></span>
              <span class="tabular text-muted-foreground">{formatNumber(item.total)} / {formatAmount(item.component.target, item.component.unit)}</span>
            </div>
            <HatchTrack value={item.fraction} expected={progress.phase === 'active' ? progress.elapsedFraction : null} label="{item.component.name} progress" />
            {#if done}
              <span class="text-xs text-muted-foreground">Target reached · {formatPercent(item.fraction)}</span>
            {:else if progress.phase === 'active'}
              <span class="flex justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  <span class="tabular font-medium text-foreground">{formatAmount(Math.abs(item.aheadBy), item.component.unit)}</span>
                  {item.aheadBy >= 0 ? 'ahead of' : 'behind'} pace
                </span>
                <span class="tabular">Group needs {formatAmount(item.neededPerDay, item.component.unit)}/day</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .goal-line {
    stroke-dasharray: 1;
    animation: draw-stroke 1100ms var(--ease-out-quint) both;
    --stroke-length: 1;
  }

  .goal-area {
    animation: area-in 900ms var(--ease-out-quint) 200ms both;
  }

  @keyframes area-in {
    from {
      opacity: 0;
    }
  }
</style>
