<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left'
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import type { ComponentPeriod, GoalDetail } from '$shared/api'
  import { addDays } from '$shared/dates'
  import { formatAmount } from '$shared/units'
  import { formatDate, formatDayLabel, formatNumber, formatPercent } from '$lib/format'
  import type { GoalProgress } from '$lib/progress'
  import { calendarPages, type LogCell, type TrainingLog } from '$lib/scorecard'

  let { goal, log, progress, month }: { goal: GoalDetail; log: TrainingLog; progress: GoalProgress; month: boolean } = $props()

  const HEIGHT = 150
  const PAD = { left: 2, right: 40, top: 14, bottom: 20 }
  const Y_MAX = 1.08
  const MAX_TICKS = 4
  const SORT_TILES_FROM = 7
  const TILE_ROWS = 2
  const TILE_GAP = 8
  const TO_DATE: Record<ComponentPeriod, string> = { day: '', week: 'week to date', month: 'month to date' }
  const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

  let width = $state(0)
  let detailWidth = $state(0)
  let picked = $state<string | null>(null)
  let turned = $state<number | null>(null)
  let allTiles = $state(false)

  const days = $derived(log.days)
  const byDate = $derived(new Map(days.map((day, i) => [day.date, i])))
  const finished = $derived(progress.phase === 'finished')
  const lastIndex = $derived(days.length - 1)
  const index = $derived((picked === null ? undefined : byDate.get(picked)) ?? lastIndex)
  const day = $derived(days[index])
  const total = $derived(progress.totalDays)
  const daily = $derived(goal.components.every((c) => c.period === 'day'))

  const plotWidth = $derived(Math.max(0, width - PAD.left - PAD.right))
  const x = (d: number) => PAD.left + (d / total) * plotWidth
  const y = (v: number) => PAD.top + (1 - v / Y_MAX) * (HEIGHT - PAD.top - PAD.bottom)
  const floor = HEIGHT - PAD.bottom
  const points = $derived([[x(0), y(0)], ...days.map((d, i) => [x(i + 1), y(d.cumulative)])])
  const line = $derived(points.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' '))
  const here = $derived(points[days.length])
  const mark = $derived(points[index + 1])
  const sameMonth = $derived(goal.startDate.slice(0, 7) === goal.endDate.slice(0, 7))
  const tickLabel = (d: number) => {
    const date = addDays(goal.startDate, d - 1)
    return sameMonth ? String(Number(date.slice(8))) : formatDate(date)
  }
  const ticks = $derived.by(() => {
    const step = 7 * Math.ceil(total / 7 / (sameMonth ? MAX_TICKS : MAX_TICKS - 1))
    const list: number[] = []
    for (let d = step; total - d >= step / 2; d += step) list.push(d)
    return list
  })

  const pages = $derived(calendarPages(goal.startDate, goal.endDate))
  const pageIndex = $derived(turned ?? Math.max(0, pages.findIndex((p) => p.weeks.some((w) => w.includes(day.date)))))
  const page = $derived(pages[Math.min(pageIndex, pages.length - 1)])
  const spansMonths = $derived(!page.label && !sameMonth)
  const dayNumber = (date: string) => (spansMonths && date.endsWith('-01') ? formatDate(date) : String(Number(date.slice(8))))
  const weekAverage = (week: (string | null)[]) => {
    const past = week.flatMap((date) => {
      const i = date ? byDate.get(date) : undefined
      return i !== undefined && days[i].cells.length && (finished || date! < progress.today) ? [days[i].fraction] : []
    })
    return past.length ? past.reduce((sum, f) => sum + f, 0) / past.length : null
  }

  const met = (cell: LogCell) => cell.soFar + 1e-9 >= cell.due
  const gap = (cell: LogCell) => cell.component.weight * (1 - Math.min(1, cell.soFar / cell.due))
  const tiles = $derived(day.cells.length < SORT_TILES_FROM ? day.cells : day.cells.toSorted((a, b) => Number(met(a)) - Number(met(b)) || gap(b) - gap(a)))
  const perRow = $derived(Math.max(2, Math.floor((detailWidth + TILE_GAP) / (Math.max(70, detailWidth * 0.22) + TILE_GAP))))
  const clipped = $derived(tiles.length >= SORT_TILES_FROM && tiles.length > perRow * TILE_ROWS)
  const shown = $derived(clipped && !allTiles ? tiles.slice(0, perRow * TILE_ROWS) : tiles)

  function select(date: string) {
    picked = date
    turned = null
    allTiles = false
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

<section class="you-card rise-in" aria-label={month ? 'The month' : 'The goal'}>
  <div class="card-head">
    <h2>{month ? 'The month' : 'The goal'}</h2>
    <span class="eyebrow tab">
      {finished ? 'Finished' : progress.daysLeft === 1 ? 'Last day' : `${progress.daysLeft} days left`}
    </span>
  </div>
  <div class="arc-hero">
    <div>
      <div class="big tab">
        {#if log.projection === null}–{:else}{Math.round(log.projection * 100)}<small>%</small>{/if}
      </div>
      <div class="cap">{finished ? 'of your share, final' : log.projection === null ? 'projection starts tomorrow' : 'projected finish'}</div>
    </div>
    <div class="legend" aria-hidden="true">
      <span>You <i></i></span>
      {#if !finished && log.projection !== null}<span>At this rate <i class="dash"></i></span>{/if}
      <span>Even pace <i class="pace"></i></span>
    </div>
  </div>
  <div bind:clientWidth={width}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg
      class="chart" viewBox="0 0 {width} {HEIGHT}" role="img" tabindex="0" data-no-swipe
      aria-label="Your share of the goal reached day by day, against an even pace. {formatDayLabel(day.date, progress.today)}: {formatPercent(day.cumulative)}."
      onpointerdown={scrub} onpointermove={scrub} onkeydown={step}
    >
      {#if width}
        {#each ticks as d (d)}
          <line x1={x(d)} x2={x(d)} y1={PAD.top} y2={floor} stroke="var(--border)" />
          <text x={x(d)} y={HEIGHT - 5} text-anchor="middle">{tickLabel(d)}</text>
        {/each}
        <text x={PAD.left} y={HEIGHT - 5}>{tickLabel(1)}</text>
        {#if total > 1}<text x={x(total)} y={HEIGHT - 5} text-anchor="middle">{tickLabel(total)}</text>{/if}
        <line x1={PAD.left} x2={x(total)} y1={y(1)} y2={y(1)} stroke="var(--border)" />
        <line x1={PAD.left} x2={x(total)} y1={floor} y2={floor} stroke="var(--border)" />
        <text x={PAD.left} y={y(1) - 4}>100%</text>
        <path class="area" d="{line} L{here[0]} {floor} L{PAD.left} {floor} Z" fill="var(--highlight)" />
        <line x1={x(0)} y1={y(0)} x2={x(total)} y2={y(1)} stroke="var(--ring)" stroke-width="1.5" stroke-dasharray="3 4" />
        {#if !finished && log.projection !== null && days.length < total}
          <line x1={here[0]} y1={here[1]} x2={x(total)} y2={y(log.projection)} stroke="var(--foreground)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round" />
          <circle cx={x(total)} cy={y(log.projection)} r="3.5" fill="var(--card)" stroke="var(--foreground)" stroke-width="2" />
          <text class="end" x={x(total) + 8} y={y(log.projection) + 3.5}>{formatPercent(log.projection)}</text>
        {/if}
        <path d={line} fill="none" stroke="var(--foreground)" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" />
        <line x1={mark[0]} x2={mark[0]} y1={mark[1]} y2={floor} stroke="var(--foreground)" />
        <circle cx={mark[0]} cy={mark[1]} r="4.5" fill="var(--foreground)" stroke="var(--card)" stroke-width="2" />
      {/if}
    </svg>
  </div>

  {#if pages.length > 1}
    <div class="pager">
      <button aria-label="Previous month" disabled={pageIndex === 0} onclick={() => (turned = pageIndex - 1)}><ChevronLeftIcon class="size-4" /></button>
      <span aria-live="polite">{page.label}</span>
      <button aria-label="Next month" disabled={pageIndex === pages.length - 1} onclick={() => (turned = pageIndex + 1)}><ChevronRightIcon class="size-4" /></button>
    </div>
  {/if}
  <div class="cal" class:paged={pages.length > 1}>
    {#each DOW as letter, i (i)}<span class="dow" aria-hidden="true">{letter}</span>{/each}
    <span class="dow text-right" title="Average for the week">Wk</span>
    {#each page.weeks as week (week.find(Boolean))}
      {@const average = weekAverage(week)}
      {#each week as date, i (i)}
        {@const logged = date ? days[byDate.get(date) ?? -1] : undefined}
        {#if !date}
          <span></span>
        {:else if !logged}
          <span class="day future" aria-label={formatDate(date)}><span class="n">{dayNumber(date)}</span></span>
        {:else}
          <button
            class="day" class:full={logged.full} class:missed={logged.missed} class:hatched={logged.missed}
            class:today={!finished && date === progress.today}
            class:rest={!logged.cells.length}
            aria-pressed={date === day.date} aria-label="{formatDayLabel(date, progress.today)}, {formatPercent(logged.fraction)}"
            onclick={() => select(date)}
          >
            <span class="fill" style:height="{logged.full ? 100 : logged.fraction * 100}%"></span>
            <span class="n">{dayNumber(date)}</span>
          </button>
        {/if}
      {/each}
      <span class="wk tab" class:muted={average === null}>
        {#if average === null}–{:else if average >= 1}<span class="mark">100%</span>{:else}{formatPercent(average)}{/if}
      </span>
    {/each}
  </div>

  <div class="detail" aria-live="polite">
    <div class="detail-head">
      <span>
        {formatDayLabel(day.date, progress.today)}
        {#if tiles.length >= SORT_TILES_FROM}<span class="muted tab">· {tiles.filter(met).length} of {tiles.length} met</span>{/if}
      </span>
      {#if tiles.length}
        <span class="tab">
          {#if day.full}<span class="mark">{daily ? 'Full day' : 'On pace'}</span>{:else}{formatPercent(day.fraction)} {daily ? 'of the day' : 'of pace'}{/if}
        </span>
      {/if}
    </div>
    <div bind:clientWidth={detailWidth}>
      {#if tiles.length}
        <div class="detail-grid">
          {#each shown as cell (cell.component.id)}
            {@const c = cell.component}
            <div class:met={met(cell)}>
              <div class="eyebrow" title={c.name}>{c.name}</div>
              <div class="v tab">{formatNumber(cell.soFar)} <span>/ {formatAmount(cell.due, c.unit)}</span></div>
              <div class="mini"><i style:width="{Math.min(100, (cell.soFar / cell.due) * 100)}%"></i></div>
              {#if c.period !== 'day'}
                <div class="sub">{TO_DATE[c.period]}{cell.logged ? ` · ${formatNumber(cell.logged)} that day` : ''}</div>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="mt-2 text-xs muted">The group had already reached every target.</p>
      {/if}
    </div>
    {#if clipped}
      <button class="more" aria-expanded={allTiles} onclick={() => (allTiles = !allTiles)}>
        {allTiles ? 'Show fewer' : `Show all ${tiles.length}`}<ChevronDownIcon class="chev size-3" />
      </button>
    {/if}
  </div>

  <div class="stats tab">
    <div><b>{log.full}</b><span>{daily ? 'full days' : 'days on pace'}</span></div>
    <div><b>{log.best}</b><span>best streak</span></div>
    <div><b>{log.missed}</b><span>missed</span></div>
  </div>
</section>
