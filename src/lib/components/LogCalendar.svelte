<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left'
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import type { ComponentPeriod, GoalDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import ReachedTotal from '$lib/components/ReachedTotal.svelte'
  import * as Popover from '$lib/components/ui/popover'
  import { formatDate, formatDateRange, formatDayLabel, formatNumberDown, formatPercent } from '$lib/format'
  import { expand } from '$lib/motion'
  import type { GoalProgress } from '$lib/progress'
  import { calendarPages, type LogCell, type LogDay } from '$lib/scorecard'
  import { cn } from '$lib/utils'

  let { goal, days, progress, picked = $bindable(null), title, detail = 'inline' }: {
    goal: GoalDetail
    /** One per day of the goal so far. Must not be empty. */
    days: LogDay[]
    progress: GoalProgress
    /** The selected date. Null follows the latest day. */
    picked?: string | null
    /** Heads the calendar as a card of its own, with the dates beneath. Without it the dates are the heading. */
    title?: string
    /** Where a day's activities show: in a panel under the calendar for the selected day, or in a popover on the tapped day. */
    detail?: 'inline' | 'popover'
  } = $props()

  const SORT_FROM = 6
  const SHOWN = 4
  const TO_DATE: Record<ComponentPeriod, string> = { day: '', week: 'this week', month: 'this month' }
  const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
  /** The most weeks a calendar month touches. Month pages all take this many rows, so paging does not move the page below. */
  const MONTH_ROWS = 6
  /** Keeps a day's popover clear of the app header and the bottom nav. */
  const POPOVER_PADDING = { top: 76, bottom: 104, left: 12, right: 12 }

  // Both last only while the same day stays selected.
  let turned = $state<{ page: number; from: string } | null>(null)
  let allRowsFor = $state<string | null>(null)
  let opened = $state<string | null>(null)

  const byDate = $derived(new Map(days.map((day, i) => [day.date, i])))
  const finished = $derived(progress.phase === 'finished')
  const day = $derived(days[(picked === null ? undefined : byDate.get(picked)) ?? days.length - 1])
  const daily = $derived(goal.components.every((c) => c.period === 'day'))
  /** The day drawn as selected: the one whose panel or open popover is showing. */
  const marked = $derived(detail === 'popover' ? opened : day.date)

  const pages = $derived(calendarPages(goal.startDate, goal.endDate))
  const pageIndex = $derived(
    Math.min(pages.length - 1, turned?.from === day.date ? turned.page : Math.max(0, pages.findIndex((p) => p.weeks.some((w) => w.includes(day.date))))),
  )
  const page = $derived(pages[pageIndex])
  const todayPage = $derived(progress.phase === 'active' ? pages.findIndex((p) => p.weeks.some((w) => w.includes(progress.today))) : -1)
  const spareRows = $derived(pages.length > 1 ? Math.max(0, MONTH_ROWS - page.weeks.length) : 0)
  const dates = $derived(page.label || formatDateRange(goal.startDate, goal.endDate))
  const weekAverage = (week: (string | null)[]) => {
    const past = week.flatMap((date) => {
      const i = date ? byDate.get(date) : undefined
      return i !== undefined && days[i].cells.length && (finished || date! < progress.today) ? [days[i].fraction] : []
    })
    return past.length ? past.reduce((sum, f) => sum + f, 0) / past.length : null
  }

  const met = (cell: LogCell) => cell.soFar + 1e-9 >= cell.due
  const gap = (cell: LogCell) => cell.component.weight * (1 - Math.min(1, cell.soFar / cell.due))
  const sorted = (cells: LogCell[]) => (cells.length < SORT_FROM ? cells : cells.toSorted((a, b) => Number(met(a)) - Number(met(b)) || gap(b) - gap(a)))

  const turn = (by: number) => (turned = { page: pageIndex + by, from: day.date })

  function showToday() {
    picked = null
    turned = null
    opened = null
  }

  const dayClass = (logged: LogDay) =>
    cn(
      'tabular group/day mx-auto grid h-10 w-full max-w-10 place-items-center rounded-[12px] text-xs font-medium outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring',
      logged.full ? 'text-highlight-foreground' : (!logged.cells.length || logged.missed) && 'text-muted-foreground',
      logged.date === marked ? 'bg-secondary ring-1 ring-foreground/20 ring-inset' : 'hover:bg-secondary/60',
    )
  const dayLabel = (logged: LogDay) => `${formatDayLabel(logged.date, progress.today)}, ${formatPercent(logged.fraction)}`
</script>

{#snippet cellRow(cell: LogCell)}
  {@const c = cell.component}
  <li class="flex items-baseline justify-between gap-3">
    <span class="min-w-0 truncate" title={c.name}>
      {c.name}{#if c.period !== 'day'}<span class="text-xs text-muted-foreground">&nbsp;· {TO_DATE[c.period]}</span>{/if}
    </span>
    <span class="tabular max-w-[55%] shrink-0 truncate">
      <ReachedTotal reached={met(cell)}>{formatNumberDown(cell.soFar)}</ReachedTotal>
      <span class="text-muted-foreground">/ {formatAmount(cell.due, c.unit)}</span>
    </span>
  </li>
{/snippet}

<!-- A day closes its ring as the group nears that day's targets, and fills in once it gets there. -->
{#snippet ring(fraction: number, full: boolean)}
  <svg viewBox="0 0 32 32" class="absolute inset-0 size-full -rotate-90" aria-hidden="true">
    {#if full}
      <circle cx="16" cy="16" r="16" class="fill-highlight" />
    {:else}
      <circle cx="16" cy="16" r="14.75" fill="none" stroke="var(--hatch)" stroke-width="2.5" />
      {#if fraction > 0}
        <circle cx="16" cy="16" r="14.75" fill="none" stroke="var(--foreground)" stroke-width="2.5" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset={1 - Math.min(1, fraction)} class="day-arc" />
      {/if}
    {/if}
  </svg>
{/snippet}

{#snippet dayFace(logged: LogDay)}
  <span class="relative grid aspect-square w-full max-w-8 place-items-center transition-transform duration-200 ease-out-quint group-active/day:scale-90">
    {#if logged.cells.length}{@render ring(logged.fraction, logged.full)}{/if}
    <span class={cn('relative', !finished && logged.date === progress.today && 'font-bold')}>{Number(logged.date.slice(8))}</span>
    {#if !finished && logged.date === progress.today}<span class="absolute bottom-[12%] size-[3px] rounded-full bg-current"></span>{/if}
  </span>
{/snippet}

{#snippet dayDetail(day: LogDay)}
  {@const rows = sorted(day.cells)}
  {@const clipped = rows.length >= SORT_FROM}
  {@const head = clipped ? rows.slice(0, SHOWN) : rows}
  {@const tail = clipped ? rows.slice(SHOWN) : []}
  {@const allRows = allRowsFor === day.date}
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
        onclick={() => (allRowsFor = allRows ? null : day.date)}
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
{/snippet}

<div class="flex items-center justify-between gap-3">
  {#if title}
    <div class="min-w-0">
      <h2 class="font-semibold tracking-tight">{title}</h2>
      <p class="mt-0.5 text-xs text-muted-foreground" aria-live="polite">{dates}</p>
    </div>
  {:else}
    <h3 class="text-sm font-semibold tracking-tight" aria-live="polite">{dates}</h3>
  {/if}
  {#if pages.length > 1}
    <div class="-my-1 flex shrink-0 items-center gap-1">
      {#if todayPage >= 0 && pageIndex !== todayPage}
        <button type="button" class="h-8 rounded-full bg-secondary px-3 text-xs font-medium transition-colors hover:bg-accent" onclick={showToday}>Today</button>
      {/if}
      <button type="button" class="grid size-8 place-items-center rounded-full bg-secondary transition-colors hover:bg-accent disabled:opacity-40" aria-label="Previous month" disabled={pageIndex === 0} onclick={() => turn(-1)}>
        <ChevronLeftIcon class="size-4" />
      </button>
      <button type="button" class="grid size-8 place-items-center rounded-full bg-secondary transition-colors hover:bg-accent disabled:opacity-40" aria-label="Next month" disabled={pageIndex === pages.length - 1} onclick={() => turn(1)}>
        <ChevronRightIcon class="size-4" />
      </button>
    </div>
  {/if}
</div>
<div class="mt-3 grid grid-cols-[repeat(7,minmax(0,1fr))_2.75rem] items-center gap-x-1 gap-y-0.5">
  {#each DOW as letter, i (i)}<span class="text-center text-[11px] text-muted-foreground" aria-hidden="true">{letter}</span>{/each}
  <span class="text-right text-[11px] text-muted-foreground" title="Average for the week">Avg</span>
  {#each page.weeks as week (week.find(Boolean))}
    {@const average = weekAverage(week)}
    {#each week as date, i (i)}
      {@const logged = date ? days[byDate.get(date) ?? -1] : undefined}
      {#if !date}
        <span></span>
      {:else if !logged}
        <span class="tabular grid h-10 place-items-center text-xs text-muted-foreground/60" aria-label={formatDate(date)}>{Number(date.slice(8))}</span>
      {:else if detail === 'popover'}
        <Popover.Root bind:open={() => opened === date, (open) => (opened = open ? date : opened === date ? null : opened)}>
          <Popover.Trigger class={dayClass(logged)} aria-label={dayLabel(logged)}>{@render dayFace(logged)}</Popover.Trigger>
          <Popover.Content collisionPadding={POPOVER_PADDING} onOpenAutoFocus={(event) => event.preventDefault()} class="max-h-(--bits-popover-content-available-height) w-72 max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto rounded-2xl px-4 py-3.5">
            {@render dayDetail(logged)}
          </Popover.Content>
        </Popover.Root>
      {:else}
        <button type="button" class={dayClass(logged)} aria-pressed={date === day.date} aria-label={dayLabel(logged)} onclick={() => (picked = date)}>
          {@render dayFace(logged)}
        </button>
      {/if}
    {/each}
    <span class={cn('tabular text-right text-xs', average !== null && average >= 1 ? 'font-semibold' : 'text-muted-foreground')}>
      {average === null ? '' : formatPercent(Math.min(1, average))}
    </span>
  {/each}
  {#each { length: spareRows } as _, i (i)}<span class="col-span-full h-10" aria-hidden="true"></span>{/each}
</div>
<p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
  <span class="flex items-center gap-1.5"><span class="relative size-3">{@render ring(1, true)}</span>{daily ? 'Full day' : 'On pace'}</span>
  <span class="flex items-center gap-1.5"><span class="relative size-3">{@render ring(0.6, false)}</span>Partly</span>
  <span class="flex items-center gap-1.5"><span class="relative size-3">{@render ring(0, false)}</span>Nothing logged</span>
</p>

{#if detail === 'inline'}
  <div class="mt-4 rounded-[14px] bg-secondary/60 px-4 py-3.5 text-sm" aria-live="polite">
    {@render dayDetail(day)}
  </div>
{/if}

<style>
  .day-arc {
    transition: stroke-dashoffset 700ms var(--ease-out-quint);
  }

  @starting-style {
    .day-arc {
      stroke-dashoffset: 1;
    }
  }
</style>
