<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import HatchTrack from '$lib/components/HatchTrack.svelte'
  import PillTabs from '$lib/components/PillTabs.svelte'
  import { dayWord, formatCountdown, formatNumber, formatNumberDown, roundDays, whose } from '$lib/format'
  import { expand } from '$lib/motion'
  import { goalShares, periodsSpanGoal, personalGoals, sharedPeriodLabel, type PersonalScope } from '$lib/personal-goals'
  import type { GoalProgress } from '$lib/progress'
  import { prioritize, score } from '$lib/scorecard'
  import { cn } from '$lib/utils'

  let { group, goal, userId, who = null, progress, now, month }: {
    group: GroupDetail; goal: GoalDetail; userId: string
    /** The member's name when the card shows someone other than the viewer. */
    who?: string | null
    progress: GoalProgress; now: Date; month: boolean
  } = $props()

  const SHOWN = 5
  const their = $derived(whose(who))

  let scope = $state<PersonalScope>('period')
  let all = $state(false)

  const finished = $derived(progress.phase === 'finished')
  const whole = $derived(goalShares(group, goal, userId, now))
  const current = $derived(finished ? [] : personalGoals(group, goal, userId, now))
  // One view is enough once the goal is over, the group is done, or the current period is the whole goal.
  const tabs = $derived(current.length > 0 && !periodsSpanGoal(goal, progress.today))
  const overall = $derived(!tabs || scope === 'goal')
  const period = $derived(sharedPeriodLabel(current.map((row) => row.component)))
  const wholeLabel = $derived(month ? 'Month' : 'Whole goal')
  const options = $derived<{ value: PersonalScope; label: string }[]>([
    { value: 'period', label: period ? period[0].toUpperCase() + period.slice(1) : 'Now' },
    { value: 'goal', label: wholeLabel },
  ])
  const rows = $derived(prioritize(overall ? whole : current, overall))
  const head = $derived(rows.slice(0, SHOWN))
  const tail = $derived(rows.slice(SHOWN))
  const todo = $derived(rows.filter((r) => !r.done).length)
  const percent = $derived(Math.floor(score(rows) * 100 + 1e-6))
  const daysAhead = $derived((score(whole) - progress.elapsedFraction) * progress.totalDays)

  const caption = $derived(
    finished ? `of ${their} share of the goal, final`
      : overall ? `of ${their} share of the ${month ? 'month' : 'goal'}`
      : period ? `of ${their} targets for ${period}` : `of ${their} current targets`,
  )
  const status = $derived.by(() => {
    if (finished) return todo ? null : { label: 'Share complete', good: true }
    if (!overall) return todo ? { label: `${todo} to go`, good: false } : { label: 'All done', good: true }
    const days = roundDays(daysAhead)
    if (!days) return { label: 'On pace', good: true }
    return { label: `${formatNumber(days)} ${dayWord(days)} ${daysAhead > 0 ? 'ahead' : 'behind'}`, good: daysAhead > 0 }
  })
</script>

{#snippet activity(row: (typeof rows)[number])}
  {@const c = row.component}
  <li class="flex flex-col gap-1.5 py-2.5">
    <div class="flex items-baseline justify-between gap-3">
      <span class="min-w-0 truncate text-sm font-medium" title={c.name}>{c.name}</span>
      <span class="tabular max-w-[60%] shrink-0 truncate text-sm">
        <!-- Yellow text is unreadable on a light card, so light mode marks a reached target like a highlighter instead. -->
        <span class={cn('text-base font-semibold', row.done && 'rounded-md bg-highlight px-1 text-highlight-foreground dark:bg-transparent dark:px-0 dark:text-highlight')}>
          {formatNumberDown(row.logged)}
        </span>
        <span class="text-muted-foreground">/ {formatAmount(row.target, c.unit)}</span>
      </span>
    </div>
    <HatchTrack
      value={row.logged / row.target}
      expected={overall && !finished ? progress.elapsedFraction : null}
      expectedLabel="Where an even pace puts {who ?? 'you'} today"
      label="{c.name} progress"
      size="sm"
    />
    <p class="flex justify-between gap-3 text-xs text-muted-foreground">
      <span class="tabular min-w-0 truncate">{row.done ? 'Done' : `${formatAmount(row.remaining, c.unit)} to go`}</span>
      {#if !row.done && !finished}
        <span class="tabular shrink-0">
          {#if overall}
            {formatAmount(Math.ceil((row.remaining / progress.daysLeft) * 10) / 10, c.unit)}/day to finish
          {:else}
            {period ? '' : `${row.period} · `}{formatCountdown(row.msLeft)} left
          {/if}
        </span>
      {/if}
    </p>
  </li>
{/snippet}

<section class="rise-in rounded-card bg-card p-4 sm:p-5" aria-labelledby="share-heading">
  <div class="flex items-center justify-between gap-3">
    <h2 id="share-heading" class="font-semibold tracking-tight">{who ? `${their} share` : 'Your share'}</h2>
    {#if tabs}<PillTabs {options} bind:value={scope} label="Period" />{/if}
  </div>

  <div class="mt-4 flex items-end justify-between gap-3">
    <div class="min-w-0">
      <div class="tabular text-[2.6rem] leading-none font-semibold tracking-[-0.04em]">{percent}%</div>
      <p class="mt-1.5 text-[0.8rem] text-muted-foreground">{caption}</p>
    </div>
    {#if status}
      <span class={cn('tabular shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', status.good ? 'bg-highlight text-highlight-foreground' : 'bg-secondary')}>
        {status.label}
      </span>
    {/if}
  </div>

  <ul class="mt-3 divide-y border-t">
    {#each head as row (row.component.id)}{@render activity(row)}{/each}
  </ul>
  {#if all && tail.length}
    <ul class="divide-y border-t" transition:expand>
      {#each tail as row (row.component.id)}{@render activity(row)}{/each}
    </ul>
  {/if}

  {#if rows.length > SHOWN}
    <button
      type="button"
      class="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-2 text-sm font-medium transition-colors hover:bg-accent"
      aria-expanded={all}
      onclick={() => (all = !all)}
    >
      <span>
        {all ? 'Show fewer' : `Show all ${rows.length} activities`}
        {#if !all && rows.length - todo}<span class="font-normal text-muted-foreground">· {rows.length - todo} done</span>{/if}
      </span>
      <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', all && 'rotate-180')} />
    </button>
  {/if}
  {#if !finished && !current.length}
    <p class="pt-1 text-xs text-muted-foreground">The group has reached every target, so this is {their} share of the whole goal.</p>
  {/if}
</section>
