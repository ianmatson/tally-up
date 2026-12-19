<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left'
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import type { ComponentPeriod, GoalDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import { formatDate, formatDateRange, formatDayLabel, formatNumberDown, formatPercent, whose } from '$lib/format'
  import { expand } from '$lib/motion'
  import type { GoalProgress } from '$lib/progress'
  import { calendarPages, type LogCell, type TrainingLog } from '$lib/scorecard'
  import { cn } from '$lib/utils'

  let { goal, log, progress, month, who = null }: {
    goal: GoalDetail; log: TrainingLog; progress: GoalProgress; month: boolean
    /** The member's name when the card shows someone other than the viewer. */
    who?: string | null
  } = $props()

  const their = $derived(whose(who))

  const HEIGHT = 168
  const PAD = { left: 38, right: 6, top: 10, bottom: 24 }
  const Y_TICKS = [0, 0.5, 1]
  const SORT_FROM = 6
  const SHOWN = 4
  const TO_DATE: Record<ComponentPeriod, string> = { day: '', week: 'this week so far', month: 'this month so far' }
  const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

  let width = $state(0)
  let picked = $state<string | null>(null)
  let turned = $state<number | null>(null)
  let allRows = $state(false)

  const days = $derived(log.days)
  const byDate = $derived(new Map(days.map((day, i) => [day.date, i])))
  const finished = $derived(progress.phase === 'finished')
  const lastIndex = $derived(days.length - 1)
  const index = $derived((picked === null ? undefined : byDate.get(picked)) ?? lastIndex)
  const day = $derived(days[index])
  const total = $derived(progress.totalDays)
  const daily = $derived(goal.components.every((c) => c.period === 'day'))
  const projecting = $derived(!finished && log.projection !== null && days.length < total)

  const plotWidth = $derived(Math.max(0, width - PAD.left - PAD.right))
  const floor = HEIGHT - PAD.bottom
  const x = (d: number) => PAD.left + (d / total) * plotWidth
  const y = (v: number) => PAD.top + (1 - Math.min(1, v)) * (floor - PAD.top)
  const points = $derived([[x(0), y(0)], ...days.map((d, i) => [x(i + 1), y(d.cumulative)])])
  const line = $derived(points.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' '))
  const here = $derived(points[days.length])
  const mark = $derived(points[index + 1])

  const pages = $derived(calendarPages(goal.startDate, goal.endDate))
  const pageIndex = $derived(Math.min(pages.length - 1, turned ?? Math.max(0, pages.findIndex((p) => p.weeks.some((w) => w.includes(day.date))))))
  const page = $derived(pages[pageIndex])
  const weekAverage = (week: (string | null)[]) => {
    const past = week.flatMap((date) => {
      const i = date ? byDate.get(date) : undefined
      return i !== undefined && days[i].cells.length && (finished || date! < progress.today) ? [days[i].fraction] : []
    })
    return past.length ? past.reduce((sum, f) => sum + f, 0) / past.length : null
  }

  const met = (cell: LogCell) => cell.soFar + 1e-9 >= cell.due
  const gap = (cell: LogCell) => cell.component.weight * (1 - Math.min(1, cell.soFar / cell.due))
  const rows = $derived(day.cells.length < SORT_FROM ? day.cells : day.cells.toSorted((a, b) => Number(met(a)) - Number(met(b)) || gap(b) - gap(a)))
  const clipped = $derived(rows.length >= SORT_FROM)
  const head = $derived(clipped ? rows.slice(0, SHOWN) : rows)
  const tail = $derived(clipped ? rows.slice(SHOWN) : [])

  function select(date: string) {
    picked = date
    turned = null
    allRows = false
  }

  function scrub(event: PointerEvent) {
    if (event.type === 'pointermove' && !event.buttons) return
    const box = (event.currentTarget as SVGElement).getBoundingClientRect()
    const d = Math.round(((event.clientX - box.left - PAD.left) / plotWidth) * total)
    select(days[Math.max(0, Math.min(lastIndex, d - 1))].date)
  }

  function step(event: KeyboardEvent) {
    const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!move) return
    event.preventDefault()
    select(days[Math.max(0, Math.min(lastIndex, index + move))].date)
  }
</script>

{#snippet cellRow(cell: LogCell)}
  {@const c = cell.component}
  <li class="flex items-baseline justify-between gap-3">
    <span class="min-w-0 truncate" title={c.name}>
      {c.name}{#if c.period !== 'day'}<span class="text-xs text-muted-foreground">&nbsp;· {TO_DATE[c.period]}</span>{/if}
    </span>
    <span class="tabular max-w-[55%] shrink-0 truncate">
      <span class={cn('font-semibold', met(cell) && 'rounded-md bg-highlight px-1 text-highlight-foreground dark:bg-transparent dark:px-0 dark:text-highlight')}>
        {formatNumberDown(cell.soFar)}
      </span>
      <span class="text-muted-foreground">/ {formatAmount(cell.due, c.unit)}</span>
    </span>
  </li>
{/snippet}

<section class="rise-in rounded-card bg-card p-4 sm:p-5" aria-labelledby="arc-heading">
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <h2 id="arc-heading" class="text-[0.8rem] text-muted-foreground">
        {finished ? (daily ? 'Full days' : 'Days on pace') : 'Projected finish'}
      </h2>
      <div class="tabular mt-1 text-[2.6rem] leading-none font-semibold tracking-[-0.04em]">
        {#if finished}{log.full}{:else if log.projection === null}–{:else}{Math.round(log.projection * 100)}%{/if}
      </div>
      <p class="mt-1.5 text-[0.8rem] text-muted-foreground">
        {#if finished}out of {total}
        {:else if log.projection === null}{who ? `${their} projection` : 'Your projection'} starts tomorrow
        {:else}of {their} share by {formatDate(goal.endDate)}, at {their} recent rate{/if}
      </p>
    </div>
    <span class="tabular mt-0.5 shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
      {finished ? 'Finished' : progress.daysLeft === 1 ? 'Last day' : `${progress.daysLeft} days left`}
    </span>
  </div>

  <div class="mt-4" bind:clientWidth={width}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg
      width={width} height={HEIGHT} viewBox="0 0 {width} {HEIGHT}" role="img" tabindex="0" data-no-swipe
      class="block touch-pan-y overflow-visible rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      aria-label="{who ? their : 'Your'} share of the {month ? 'month' : 'goal'} day by day, against an even pace. {formatDayLabel(day.date, progress.today)}: {formatPercent(day.cumulative)}."
      onpointerdown={scrub} onpointermove={scrub} onkeydown={step}
    >
      <defs>
        <linearGradient id="you-area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="0.55" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0.05" />
        </linearGradient>
      </defs>
      {#if plotWidth}
        {#each Y_TICKS as tick (tick)}
          <line x1={PAD.left} x2={PAD.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke="var(--border)" stroke-width="1" />
          <text x={PAD.left - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="tabular fill-muted-foreground text-[11px]">{formatPercent(tick)}</text>
        {/each}
        <text x={PAD.left} y={HEIGHT - 6} class="fill-muted-foreground text-[11px]">{formatDate(goal.startDate)}</text>
        {#if total > 1}
          <text x={PAD.left + plotWidth} y={HEIGHT - 6} text-anchor="end" class="fill-muted-foreground text-[11px]">{formatDate(goal.endDate)}</text>
        {/if}
        <line x1={x(0)} y1={y(0)} x2={x(total)} y2={y(1)} stroke="var(--muted-foreground)" stroke-width="1.5" stroke-dasharray="4 5" opacity="0.6" />
        <path d="{line} L{here[0].toFixed(1)} {floor} L{PAD.left} {floor} Z" fill="url(#you-area)" />
        {#if projecting}
          <line x1={here[0]} y1={here[1]} x2={x(total)} y2={y(log.projection!)} stroke="var(--foreground)" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round" />
          <circle cx={x(total)} cy={y(log.projection!)} r="3.5" fill="var(--card)" stroke="var(--foreground)" stroke-width="2" />
        {/if}
        <path d={line} fill="none" stroke="var(--foreground)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
        <line x1={mark[0]} x2={mark[0]} y1={PAD.top} y2={floor} stroke="var(--foreground)" stroke-width="1" opacity="0.3" />
        <circle cx={mark[0]} cy={mark[1]} r="4.5" fill="var(--foreground)" stroke="var(--card)" stroke-width="2" />
      {/if}
    </svg>
  </div>
  <p class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <span class="flex items-center gap-2"><span class="w-3 border-t-2 border-foreground"></span>{who ?? 'You'}</span>
    <span class="flex items-center gap-2"><span class="w-3 border-t-[1.5px] border-dashed border-muted-foreground"></span>Even pace</span>
    {#if projecting}
      <span class="flex items-center gap-2"><span class="w-3 border-t-2 border-dotted border-foreground"></span>At {their} recent rate</span>
    {/if}
  </p>

  <div class="mt-5 flex items-center justify-between gap-3 border-t pt-4">
    <h3 class="text-sm font-semibold tracking-tight" aria-live="polite">
      {page.label || formatDateRange(goal.startDate, goal.endDate)}
    </h3>
    {#if pages.length > 1}
      <div class="-my-1 flex gap-1">
        <button type="button" class="grid size-8 place-items-center rounded-full bg-secondary transition-colors hover:bg-accent disabled:opacity-40" aria-label="Previous month" disabled={pageIndex === 0} onclick={() => (turned = pageIndex - 1)}>
          <ChevronLeftIcon class="size-4" />
        </button>
        <button type="button" class="grid size-8 place-items-center rounded-full bg-secondary transition-colors hover:bg-accent disabled:opacity-40" aria-label="Next month" disabled={pageIndex === pages.length - 1} onclick={() => (turned = pageIndex + 1)}>
          <ChevronRightIcon class="size-4" />
        </button>
      </div>
    {/if}
  </div>
  <div class="mt-3 grid grid-cols-[repeat(7,minmax(0,1fr))_2.75rem] items-center gap-1">
    {#each DOW as letter, i (i)}<span class="text-center text-[11px] text-muted-foreground" aria-hidden="true">{letter}</span>{/each}
    <span class="text-right text-[11px] text-muted-foreground" title="Average for the week">Avg</span>
    {#each page.weeks as week (week.find(Boolean))}
      {@const average = weekAverage(week)}
      {#each week as date, i (i)}
        {@const logged = date ? days[byDate.get(date) ?? -1] : undefined}
        {#if !date}
          <span></span>
        {:else if !logged}
          <span class="tabular grid h-9 place-items-center rounded-lg text-xs text-muted-foreground/60" aria-label={formatDate(date)}>{Number(date.slice(8))}</span>
        {:else}
          {@const rest = !logged.cells.length}
          <button
            type="button"
            class={cn(
              'tabular relative h-9 overflow-hidden rounded-lg text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
              rest ? 'text-muted-foreground' : logged.missed ? 'hatched border border-hatch text-muted-foreground' : 'bg-secondary',
              logged.full && 'text-highlight-foreground',
              date === day.date ? 'ring-2 ring-foreground' : !finished && date === progress.today && 'ring-1 ring-muted-foreground',
            )}
            aria-pressed={date === day.date}
            aria-label="{formatDayLabel(date, progress.today)}, {formatPercent(logged.fraction)}"
            onclick={() => select(date)}
          >
            {#if !rest && !logged.missed}
              <span class={cn('absolute inset-x-0 bottom-0 bg-highlight', !logged.full && 'opacity-60')} style:height="{logged.full ? 100 : logged.fraction * 100}%"></span>
            {/if}
            <span class="relative">{Number(date.slice(8))}</span>
          </button>
        {/if}
      {/each}
      <span class={cn('tabular text-right text-xs', average === null ? 'text-muted-foreground/60' : average >= 1 ? 'font-semibold' : 'text-muted-foreground')}>
        {average === null ? '–' : formatPercent(Math.min(1, average))}
      </span>
    {/each}
  </div>
  <p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <span class="flex items-center gap-1.5"><span class="size-3 rounded-[4px] bg-highlight"></span>{daily ? 'Full day' : 'On pace'}</span>
    <span class="flex items-center gap-1.5"><span class="relative size-3 overflow-hidden rounded-[4px] bg-secondary"><span class="absolute inset-x-0 bottom-0 h-1/2 bg-highlight opacity-60"></span></span>Partly</span>
    <span class="flex items-center gap-1.5"><span class="hatched size-3 rounded-[4px] border border-hatch"></span>Nothing logged</span>
  </p>

  <div class="mt-4 rounded-[14px] bg-secondary/60 px-4 py-3.5 text-sm" aria-live="polite">
    <div class="flex items-baseline justify-between gap-3">
      <h3 class="font-semibold tracking-tight">{formatDayLabel(day.date, progress.today)}</h3>
      {#if rows.length}
        <span class="tabular shrink-0 text-xs text-muted-foreground">
          {#if day.full}{daily ? 'Full day' : 'On pace'}{:else}{formatPercent(day.fraction)} {daily ? 'of the day' : 'of pace'}{/if}
        </span>
      {/if}
    </div>
    {#if rows.length}
      <ul class="mt-2 flex flex-col gap-1.5">
        {#each head as cell (cell.component.id)}{@render cellRow(cell)}{/each}
      </ul>
      {#if allRows && tail.length}
        <ul class="mt-1.5 flex flex-col gap-1.5" transition:expand>
          {#each tail as cell (cell.component.id)}{@render cellRow(cell)}{/each}
        </ul>
      {/if}
      {#if clipped}
        <button
          type="button"
          class="-mx-2 mt-1.5 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-1.5 text-sm font-medium transition-colors hover:bg-accent"
          aria-expanded={allRows}
          onclick={() => (allRows = !allRows)}
        >
          <span>
            {allRows ? 'Show fewer' : `Show all ${rows.length} activities`}
            <span class="font-normal text-muted-foreground">· {rows.filter(met).length} met</span>
          </span>
          <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', allRows && 'rotate-180')} />
        </button>
      {/if}
    {:else}
      <p class="mt-1 text-xs text-muted-foreground">The group had already reached every target.</p>
    {/if}
  </div>

  <dl class="tabular mt-4 grid grid-cols-3 gap-3 border-t pt-4">
    {#each [
      ...(finished ? [{ label: 'days logged', value: days.filter((d) => d.cells.some((cell) => cell.logged > 0)).length }] : [{ label: daily ? 'full days' : 'days on pace', value: log.full }]),
      { label: 'best streak', value: log.best },
      { label: 'days missed', value: log.missed },
    ] as stat (stat.label)}
      <div class="flex flex-col-reverse gap-1">
        <dt class="text-xs text-muted-foreground">{stat.label}</dt>
        <dd class="text-xl leading-none font-semibold tracking-tight">{stat.value}</dd>
      </div>
    {/each}
  </dl>
</section>
