<script lang="ts">
  import type { GoalDetail } from '$shared/api'
  import CountUp from '$lib/components/CountUp.svelte'
  import LogCalendar from '$lib/components/LogCalendar.svelte'
  import { smoothPath } from '$lib/chart'
  import { formatDate, formatDayLabel, formatPercent, whose } from '$lib/format'
  import type { GoalProgress } from '$lib/progress'
  import type { TrainingLog } from '$lib/scorecard'

  let { goal, log, progress, month, who = null }: {
    goal: GoalDetail; log: TrainingLog; progress: GoalProgress; month: boolean
    /** The member's name when the card shows someone other than the viewer. */
    who?: string | null
  } = $props()

  const their = $derived(whose(who))

  const HEIGHT = 168
  const PAD = { left: 38, right: 6, top: 10, bottom: 24 }
  const Y_TICKS = [0, 0.5, 1]

  let width = $state(0)
  let picked = $state<string | null>(null)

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
  const points = $derived([[x(0), y(0)], ...days.map((d, i): [number, number] => [x(i + 1), y(d.cumulative)])] as [number, number][])
  const line = $derived(smoothPath(points))
  const here = $derived(points[days.length])
  const mark = $derived(points[index + 1])

  function scrub(event: PointerEvent) {
    if (event.type === 'pointermove' && !event.buttons) return
    const box = (event.currentTarget as SVGElement).getBoundingClientRect()
    const d = Math.round(((event.clientX - box.left - PAD.left) / plotWidth) * total)
    picked = days[Math.max(0, Math.min(lastIndex, d - 1))].date
  }

  function step(event: KeyboardEvent) {
    const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!move) return
    event.preventDefault()
    picked = days[Math.max(0, Math.min(lastIndex, index + move))].date
  }
</script>

<section class="rise-in [animation-delay:60ms] rounded-card bg-card shadow-card p-4 sm:p-5" aria-labelledby="arc-heading">
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <h2 id="arc-heading" class="text-[0.8rem] text-muted-foreground">
        {finished ? (daily ? 'Full days' : 'Days on pace') : 'Projected finish'}
      </h2>
      <div class="tabular mt-1 text-[2.6rem] leading-none font-semibold tracking-[-0.04em]">
        {#if finished}<CountUp value={log.full} format={(n) => String(Math.round(n))} />{:else if log.projection === null}–{:else}<CountUp value={log.projection} format={(n) => `${Math.round(n * 100)}%`} />{/if}
      </div>
    </div>
    <span class="tabular mt-0.5 shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
      {finished ? 'Finished' : progress.daysLeft === 1 ? 'Last day' : `${progress.daysLeft} days left`}
    </span>
  </div>
  <p class="mt-1.5 text-[0.8rem] text-muted-foreground">
    {#if finished}out of {total}
    {:else if log.projection === null}{who ? `${their} projection` : 'Your projection'} starts tomorrow
    {:else}of {their} share by {formatDate(goal.endDate)}, at {their} recent rate{/if}
  </p>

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
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="var(--chart-area-opacity)" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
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
        <path d="{line} L{here[0].toFixed(1)} {floor} L{PAD.left} {floor} Z" fill="url(#you-area)" class="appear [animation-delay:200ms]" />
        {#if projecting}
          <line x1={here[0]} y1={here[1]} x2={x(total)} y2={y(log.projection!)} stroke="var(--foreground)" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round" />
          <circle cx={x(total)} cy={y(log.projection!)} r="3.5" fill="var(--card)" stroke="var(--foreground)" stroke-width="2" />
        {/if}
        <path d={line} pathLength="1" fill="none" stroke="var(--foreground)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" class="draw-line" />
        {#if picked !== null}<line x1={mark[0]} x2={mark[0]} y1={PAD.top} y2={floor} stroke="var(--foreground)" stroke-width="1" opacity="0.3" />{/if}
        <circle cx={mark[0]} cy={mark[1]} r="5" fill="var(--highlight)" stroke="var(--foreground)" stroke-width="2" class="appear" />
      {/if}
    </svg>
  </div>
  <p class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <span class="flex items-center gap-2"><span class="w-3 border-t-2 border-foreground"></span>{who ?? 'You'}</span>
    <span class="flex items-center gap-2"><span class="w-3 border-t-[1.5px] border-dashed border-muted-foreground"></span>Even pace</span>
    {#if projecting}
      <span class="flex items-center gap-2"><span class="w-3 border-t-2 border-dotted border-foreground"></span>At {their} recent rate</span>
    {/if}
  </p>

  <div class="mt-5 border-t pt-4">
    <LogCalendar {goal} {days} {progress} bind:picked />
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
