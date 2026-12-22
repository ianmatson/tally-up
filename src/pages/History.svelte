<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import { createQuery } from '@tanstack/svelte-query'
  import type { GoalOutcome, GoalSummary, GroupDetail } from '$shared/api'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import TallyGlyph from '$lib/components/TallyGlyph.svelte'
  import { Badge } from '$lib/components/ui/badge'
  import { formatDate, formatDateRange, formatOrdinal, formatPercent } from '$lib/format'
  import { outcomesQuery } from '$lib/queries'

  let { group }: { group: GroupDetail } = $props()

  const SPARK = { width: 64, height: 22, pad: 3 }

  const outcomes = createQuery(() => outcomesQuery(group.id))
  const byGoal = $derived(new Map(outcomes.data?.map((o) => [o.goalId, o])))

  /** The group's path through the goal, drawn only as far across as the goal has run. */
  function spark({ trend, elapsed }: GoalOutcome) {
    const reach = (SPARK.width - SPARK.pad * 2) * elapsed
    const y = (v: number) => SPARK.height - SPARK.pad - Math.min(1, v) * (SPARK.height - SPARK.pad * 2)
    const points = [[SPARK.pad, y(0)], ...trend.map((v, i) => [SPARK.pad + ((i + 1) / trend.length) * reach, y(v)])]
    const line = points.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('')
    const [endX, endY] = points[points.length - 1]
    return { line, area: `${line}L${endX.toFixed(1)} ${y(0)}L${SPARK.pad} ${y(0)}Z`, endX, endY, top: y(1), floor: y(0) }
  }

  function result(goal: GoalSummary, outcome: GoalOutcome): string {
    if (outcome.phase === 'upcoming') return `Starts ${formatDate(goal.startDate)}`
    const place = outcome.you && outcome.you.of > 1 && outcome.you.share > 0 ? `You ${outcome.phase === 'finished' || goal.archived ? 'placed' : 'are'} ${formatOrdinal(outcome.you.rank)} of ${outcome.you.of}` : null
    const done = outcome.completedOn ? `Completed ${formatDate(outcome.completedOn)}` : null
    return [done, place].filter(Boolean).join(' · ') || (outcome.contributors ? `${outcome.contributors} logged` : 'Nothing logged')
  }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-3">
  <div class="rise-in pt-4 pb-2">
    <h1 class="page-title">History</h1>
    <p class="mt-0.5 text-sm text-muted-foreground">Every goal this group has taken on</p>
  </div>
  {#if group.goals.length === 0}
    <EmptyState>No goals yet.</EmptyState>
  {:else}
    <ul class="rise-in divide-y overflow-hidden rounded-card bg-card shadow-card">
      {#each group.goals as goal (goal.id)}
        {@const outcome = byGoal.get(goal.id)}
        <li>
          <a
            href={goal.archived ? `/g/${group.id}?goal=${goal.id}` : `/g/${group.id}`}
            class="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-accent"
          >
            <div class="min-w-0 flex-1">
              <div class="font-medium wrap-anywhere">{goal.name}</div>
              <div class="truncate text-sm text-muted-foreground">{formatDateRange(goal.startDate, goal.endDate)}</div>
              {#if outcome || !goal.archived}
                <div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {#if !goal.archived}<Badge variant="highlight">Current</Badge>{/if}
                  {#if outcome}{result(goal, outcome)}{/if}
                </div>
              {/if}
            </div>
            {#if outcome && outcome.phase !== 'upcoming'}
              {@const s = spark(outcome)}
              <div class="flex shrink-0 flex-col items-end gap-1">
              <div class="flex items-center justify-end gap-1">
                {#if outcome.completedOn}<TallyGlyph class="size-4" />{/if}
                <span class="tabular font-semibold">{formatPercent(Math.floor(outcome.fraction * 100) / 100)}</span>
                <span class="sr-only">of the goal reached</span>
              </div>
              <svg width={SPARK.width} height={SPARK.height} aria-hidden="true">
                <line x1={SPARK.pad} x2={SPARK.width - SPARK.pad} y1={s.top} y2={s.top} stroke="var(--border)" stroke-width="1" stroke-dasharray="2 3" />
                <line x1={SPARK.pad} x2={SPARK.width - SPARK.pad} y1={s.floor} y2={s.floor} stroke="var(--border)" stroke-width="1" />
                {#if outcome.trend.length}
                  <path d={s.area} fill="var(--highlight)" opacity="0.45" />
                  <path d={s.line} fill="none" stroke="var(--foreground)" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" />
                  <circle cx={s.endX} cy={s.endY} r="2.5" fill="var(--highlight)" stroke="var(--foreground)" stroke-width="1.5" />
                {/if}
              </svg>
              </div>
            {:else if outcome}
              <span class="text-sm text-muted-foreground">Upcoming</span>
            {:else if goal.archived}
              <span class="text-sm text-muted-foreground">Recap</span>
            {/if}
            <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</div>
