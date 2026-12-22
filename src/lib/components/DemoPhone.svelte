<script lang="ts">
  import CrownIcon from '@lucide/svelte/icons/crown'
  import BrandMark from './BrandMark.svelte'
  import CountUp from './CountUp.svelte'
  import { smoothPath } from '$lib/chart'
  import { formatPercent } from '$lib/format'

  const MEMBERS = [
    { initials: 'A', color: 'var(--series-1)', me: true },
    { initials: 'B', color: 'var(--series-3)', me: false },
    { initials: 'C', color: 'var(--series-5)', me: false },
    { initials: 'D', color: 'var(--series-2)', me: false },
  ]
  const TARGETS = [
    { name: 'Pushups', total: '137', target: '200 reps', parts: [0.34, 0.185, 0.16], crown: 'You lead · Ben 31 reps behind', mine: true },
    { name: 'Situps', total: '97', target: '150 reps', parts: [0.16, 0.31, 0.18], crown: 'Ben leads by 19 reps', mine: false },
  ]

  const DAYS = 30
  const TREND = [0.01, 0.03, 0.06, 0.07, 0.1, 0.13, 0.14, 0.18, 0.2, 0.23, 0.27, 0.28, 0.31, 0.35, 0.37, 0.41, 0.42, 0.46, 0.49, 0.53]
  const CHART = { width: 236, height: 92, top: 4 }
  const x = (day: number) => (day / DAYS) * CHART.width
  const y = (fraction: number) => CHART.top + (1 - fraction) * (CHART.height - CHART.top * 2)
  const line = smoothPath([[x(0), y(0)], ...TREND.map((v, i): [number, number] => [x(i + 1), y(v)])])
  const done = TREND[TREND.length - 1]
  const end = { x: x(TREND.length), y: y(done) }
  const projected = (done / TREND.length) * DAYS
</script>

<div class="w-[300px] shrink-0 rounded-[44px] bg-[#0e0e0e] p-2.5 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.35)] ring-1 ring-black/10 dark:ring-white/10" aria-hidden="true">
  <div class="flex h-[600px] flex-col gap-2.5 overflow-hidden rounded-[36px] bg-background px-3.5 pt-5 pb-3.5">
    <div class="flex items-center justify-between px-0.5">
      <span class="flex items-center gap-2 text-sm font-semibold tracking-tight"><BrandMark size="sm" /> Tally Up</span>
      <span class="rounded-full bg-card px-3 py-1 text-xs font-medium shadow-card">Iron Friends</span>
    </div>
    <div class="mt-1.5 flex items-start justify-between px-0.5">
      <div>
        <div class="text-xl leading-tight font-semibold tracking-tight">Morning, Ana</div>
        <div class="mt-0.5 text-[0.7rem] text-muted-foreground">November grind · day 21 of 30</div>
      </div>
      <span class="flex -space-x-1 rounded-full bg-card p-0.5 shadow-card">
        {#each MEMBERS as member (member.initials)}
          <span class="grid size-5 place-items-center rounded-full text-[0.5rem] font-semibold ring-2 ring-card {member.me ? 'bg-highlight text-highlight-foreground' : 'bg-secondary text-muted-foreground'}">{member.initials}</span>
        {/each}
      </span>
    </div>

    <div class="rounded-[18px] bg-card p-3.5 shadow-card">
      <div class="flex items-start justify-between">
        <div>
          <div class="text-[0.65rem] text-muted-foreground">Group goal</div>
          <div class="mt-0.5 text-3xl leading-none font-semibold tracking-[-0.04em]"><CountUp value={done} format={formatPercent} /></div>
        </div>
        <span class="rounded-full bg-secondary px-2 py-0.5 text-[0.65rem] font-medium">4.5 days behind</span>
      </div>
      <svg viewBox="0 0 {CHART.width} {CHART.height}" class="mt-3 block w-full overflow-visible">
        <defs>
          <linearGradient id="demo-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stop-color="var(--highlight)" stop-opacity="var(--chart-area-opacity)" />
            <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
          </linearGradient>
        </defs>
        {#each [0, 0.5, 1] as tick (tick)}<line x1="0" x2={CHART.width} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />{/each}
        <line x1={x(0)} y1={y(0)} x2={x(DAYS)} y2={y(1)} stroke="var(--muted-foreground)" stroke-width="1.25" stroke-dasharray="3 4" opacity="0.6" />
        <path d="{line}L{end.x},{y(0)}L0,{y(0)}Z" fill="url(#demo-area)" class="appear [animation-delay:400ms]" />
        <line x1={end.x} y1={end.y} x2={x(DAYS)} y2={y(projected)} stroke="var(--foreground)" stroke-width="1.75" stroke-dasharray="1 4.5" stroke-linecap="round" class="appear [animation-delay:900ms]" />
        <path d={line} pathLength="1" fill="none" stroke="var(--foreground)" stroke-width="2.25" stroke-linecap="round" class="draw-line [animation-delay:250ms]" />
        <circle cx={end.x} cy={end.y} r="4.5" fill="var(--highlight)" stroke="var(--foreground)" stroke-width="2" class="appear [animation-delay:900ms]" />
      </svg>
    </div>

    <div class="flex flex-1 flex-col rounded-[18px] bg-card p-3.5 shadow-card">
      <div class="flex items-center justify-between text-[0.8rem] font-semibold tracking-tight">Group targets <span class="rounded-full bg-secondary px-2 py-0.5 text-[0.65rem] font-medium tracking-normal">Today</span></div>
      <div class="mt-1 flex flex-1 flex-col justify-around divide-y">
        {#each TARGETS as target (target.name)}
          <div class="flex flex-col gap-1.5 py-2">
            <div class="flex items-baseline justify-between text-xs"><span class="font-medium">{target.name}</span><span class="tabular text-muted-foreground"><span class="text-[0.8rem] font-semibold text-foreground">{target.total}</span> / {target.target}</span></div>
            <div class="relative flex h-2 gap-px overflow-hidden rounded-full border border-hatch">
              <span class="hatched absolute inset-0"></span>
              {#each target.parts as part, i (i)}<span class="relative h-full" style="width: {part * 100}%; background: {MEMBERS[i].color}"></span>{/each}
            </div>
            <div class="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
              <span class="grid size-4 place-items-center rounded-full {target.mine ? 'bg-highlight text-highlight-foreground' : 'bg-secondary'}"><CrownIcon class="size-2.5" /></span>{target.crown}
            </div>
          </div>
        {/each}
      </div>
    </div>

    <div class="mt-auto grid h-12 shrink-0 grid-cols-5 items-center rounded-full bg-nav p-1 text-[0.7rem] font-medium text-foreground/70 shadow-[0_6px_20px_rgb(0_0_0/0.1)] ring-1 ring-black/5 dark:ring-white/10">
      <span class="grid h-full place-items-center rounded-full bg-primary text-primary-foreground">Home</span>
      <span class="text-center">Feed</span>
      <span class="mx-auto grid size-9 place-items-center rounded-full bg-highlight text-lg text-highlight-foreground">+</span>
      <span class="text-center">Leaders</span>
      <span class="text-center">You</span>
    </div>
  </div>
</div>
