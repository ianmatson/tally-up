<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import CrownIcon from '@lucide/svelte/icons/crown'
  import type { Snippet } from 'svelte'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import PillSelect from '$lib/components/PillSelect.svelte'
  import ScrubTrack, { type TrackStanding } from '$lib/components/ScrubTrack.svelte'
  import { crownStatus, currentStandings, type Standing } from '$lib/crowns'
  import { dayWord, formatCountdown, formatNumber, formatNumberDown, formatPercent, formatShare, memberLabel, roundDays } from '$lib/format'
  import { memberColors, OTHER_COLOR, PALETTE_SIZE } from '$lib/member-colors'
  import { expand } from '$lib/motion'
  import { dailyContributionTarget, loggedByMember, type PersonalGoal, type PersonalScope, personalGoals, sharedPeriodLabel } from '$lib/personal-goals'
  import { componentShares, creditEntries, type GoalProgress, memberScores } from '$lib/progress'
  import { prioritize } from '$lib/scorecard'
  import { cn } from '$lib/utils'

  const SCOPE_KEY = 'tally-up:personal-goal-scope'
  /** Longer lists fold everything past this many activities behind a toggle, most outstanding first. */
  const SHOWN = 5

  let { group, goal, progress, userId, now, crownsCloseIn }: {
    group: GroupDetail
    goal: GoalDetail
    progress: GoalProgress
    userId: string
    now: Date
    crownsCloseIn: number
  } = $props()

  function readScope(): PersonalScope {
    try {
      return localStorage.getItem(SCOPE_KEY) === 'goal' ? 'goal' : 'period'
    } catch {
      return 'period'
    }
  }

  let scope = $state<PersonalScope>(readScope())
  let all = $state(false)
  $effect(() => {
    try {
      localStorage.setItem(SCOPE_KEY, scope)
    } catch {}
  })

  // A day's share of the goal is small, so it needs more precision than the leaderboard's one decimal.
  const dailyShare = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 })
  const formatDailyShare = (n: number) => dailyShare.format(n)

  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const nameOf = (id: string) => memberLabel(membersById, id, userId)
  const targets = $derived(prioritize(personalGoals(group, goal, userId, now, scope), scope === 'goal'))
  const head = $derived(targets.slice(0, SHOWN))
  const tail = $derived(targets.slice(SHOWN))
  const sharedPeriod = $derived(sharedPeriodLabel(goal.components))
  const scopeOptions = $derived<{ value: PersonalScope; label: string }[]>([
    { value: 'period', label: sharedPeriod ? sharedPeriod[0].toUpperCase() + sharedPeriod.slice(1) : 'This period' },
    { value: 'goal', label: 'Overall' },
  ])
  const standings = $derived(currentStandings(goal, progress.today))
  const shares = $derived(componentShares(goal.components))
  const groupProgress = $derived(new Map(progress.components.map((c) => [c.component.id, c])))
  const scores = $derived(memberScores(group.members, goal.components, creditEntries(goal)))

  const colors = $derived(memberColors(group.members, scores))
  // The legend lists everyone else who gets a tick on the bars; your own position is the bar's fill.
  const others = $derived(
    [...colors].filter(([id, color]) => id !== userId && color !== OTHER_COLOR).map(([id, color]) => ({ id, color, name: nameOf(id) })),
  )
  const logged = $derived(loggedByMember(goal, progress.today, scope))
  const todayContribution = (id: string) => standings.overall.find((place) => place.userIds.includes(id))?.contribution ?? 0
  const totalContribution = (id: string) => scores.find((s) => s.member.id === id)?.contribution ?? 0

  const contribution = $derived.by(() => {
    const members = group.members.length
    if (scope === 'goal') return { label: 'Contribution', of: totalContribution, target: 1 / members, format: formatShare }
    const target = dailyContributionTarget(goal, progress.today, members)
    return { label: 'Contribution today', of: todayContribution, target, format: formatDailyShare }
  })

  const standingsFor = (valueOf: (id: string) => number, target: number, format: (n: number) => string): TrackStanding[] =>
    group.members.map(({ id }) => ({
      id,
      name: nameOf(id),
      value: valueOf(id) / target,
      display: format(valueOf(id)),
      color: id === userId ? null : colors.get(id)!,
    }))

  const crownFormat = (componentId: string) => (contribution: number) => {
    const component = goal.components.find((c) => c.id === componentId)!
    return formatAmount((contribution / shares.get(componentId)!) * component.target, component.unit)
  }

  const leads = (places: Standing[]) => places[0]?.userIds.length === 1 && places[0].userIds[0] === userId

  function paceText(daysAhead: number): string {
    const days = roundDays(daysAhead)
    return `${formatNumber(days)} ${dayWord(days)} ${daysAhead >= 0 ? 'ahead of' : 'behind'} pace`
  }
</script>

{#snippet row(title: string, note: string | null, mine: string, target: string, fraction: number, standings: TrackStanding[], footer: Snippet)}
  <li class="flex flex-col gap-2 py-3">
    <div class="flex items-baseline justify-between gap-3">
      <span class="min-w-0 text-sm font-medium">
        {title}
        {#if note}<span class="font-normal text-muted-foreground">{note}</span>{/if}
      </span>
      <span class="tabular shrink-0 text-sm">
        <!-- Yellow text is unreadable on a light card, so light mode marks a reached target like a highlighter instead. -->
        <span
          class={cn(
            'text-base font-semibold',
            fraction >= 1 && 'rounded-md bg-highlight px-1 text-highlight-foreground dark:bg-transparent dark:px-0 dark:text-highlight',
          )}>{mine}</span
        >
        <span class="text-muted-foreground">/ {target}</span>
      </span>
    </div>
    <ScrubTrack
      value={fraction}
      expected={scope === 'goal' && progress.phase === 'active' ? progress.elapsedFraction : null}
      expectedLabel="Where you should be today"
      title={note ? `${title} ${note}` : title}
      {standings}
    />
    {@render footer()}
  </li>
{/snippet}

{#snippet crownLine(places: Standing[], format: (n: number) => string, period: string, msLeft: number)}
  <p class="flex items-center gap-2 text-xs text-muted-foreground">
    <span
      class={cn('grid size-5 shrink-0 place-items-center rounded-full', leads(places) ? 'bg-highlight text-highlight-foreground' : 'bg-secondary')}
      aria-label={leads(places) ? 'You hold the crown' : 'Crown'}
    >
      <CrownIcon class="size-3" />
    </span>
    <span class="min-w-0 flex-1">{crownStatus(places, userId, nameOf, format) ?? `No logs yet ${period}`}</span>
    <span class="tabular shrink-0" title="Crown awarded in">{formatCountdown(msLeft)} left</span>
  </p>
{/snippet}

{#snippet groupLine(left: string, right: string)}
  <p class="flex justify-between gap-3 text-xs text-muted-foreground">
    <span class="tabular">{left}</span>
    <span class="tabular">{right}</span>
  </p>
{/snippet}

{#snippet activity(target: PersonalGoal)}
  {@const component = target.component}
  {@const groupItem = groupProgress.get(component.id)!}
  {@const format = (n: number) => formatAmount(n, component.unit)}
  {#snippet activityFooter()}
    {#if scope === 'period' && groupItem.fraction >= 1}
      <p class="text-xs text-muted-foreground">Group target reached</p>
    {:else if scope === 'period'}
      {@render crownLine(standings.byComponent.get(component.id) ?? [], crownFormat(component.id), target.period, target.msLeft)}
    {:else}
      {@render groupLine(
        `Group ${formatNumberDown(groupItem.total)} / ${format(component.target)}`,
        groupItem.total >= component.target ? 'Target reached' : `${format(Math.abs(groupItem.aheadBy))} ${groupItem.aheadBy >= 0 ? 'ahead of' : 'behind'} pace`,
      )}
    {/if}
  {/snippet}
  {@render row(
    component.name,
    scope === 'period' && !sharedPeriod ? target.period : null,
    formatNumberDown(target.logged),
    format(target.target),
    target.logged / target.target,
    standingsFor((id) => logged.get(component.id)?.get(id) ?? 0, target.target, format),
    activityFooter,
  )}
{/snippet}

<section class="rise-in rounded-card bg-card p-4 [animation-delay:60ms] sm:p-5" aria-labelledby="your-progress-heading">
  <div class="flex items-center justify-between gap-3">
    <h2 id="your-progress-heading" class="font-semibold tracking-tight">Your progress</h2>
    <PillSelect bind:value={scope} options={scopeOptions} label="Progress period" size="sm" />
  </div>

  <p class="mt-1 text-xs text-muted-foreground">
    {scope === 'period' ? 'Targets reset at the start of each period.' : 'Your equal share of the full goal.'}
  </p>
  {#if others.length}
    <ul class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="Bar legend">
      <li class="flex items-center gap-1.5"><span class="h-2 w-3 rounded-full bg-foreground" aria-hidden="true"></span>You</li>
      {#each others as other (other.id)}
        <li class="flex items-center gap-1.5">
          <span class="h-3 w-[3px] rounded-full" style="background: {other.color}" aria-hidden="true"></span>{other.name}
        </li>
      {/each}
      {#if group.members.length > PALETTE_SIZE}<li>Top {PALETTE_SIZE} shown</li>{/if}
    </ul>
  {/if}

  <ul class="mt-1 divide-y">
    {#if contribution.target > 0}
      {@const mine = contribution.of(userId)}
      {#snippet contributionFooter()}
        {#if scope === 'period'}
          {@render crownLine(standings.overall, formatDailyShare, 'today', crownsCloseIn)}
        {:else}
          {@render groupLine(`Group ${formatPercent(Math.min(1, progress.overallFraction))}`, progress.complete ? 'Goal complete' : paceText(progress.daysAhead))}
        {/if}
      {/snippet}
      {@render row(
        contribution.label,
        null,
        contribution.format(mine),
        contribution.format(contribution.target),
        mine / contribution.target,
        standingsFor(contribution.of, contribution.target, contribution.format),
        contributionFooter,
      )}
    {/if}

    {#each head as target (target.component.id)}{@render activity(target)}{/each}
  </ul>
  {#if all && tail.length}
    <ul class="divide-y border-t" transition:expand>
      {#each tail as target (target.component.id)}{@render activity(target)}{/each}
    </ul>
  {/if}
  {#if tail.length}
    <button
      type="button"
      class="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-2 text-sm font-medium transition-colors hover:bg-accent"
      aria-expanded={all}
      onclick={() => (all = !all)}
    >
      <span>{all ? 'Show fewer' : `Show all ${targets.length} activities`}</span>
      <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', all && 'rotate-180')} />
    </button>
  {/if}

  {#if scope === 'period' && targets.length === 0}
    <p class="pt-3 pb-1 text-sm text-muted-foreground">The group has hit every activity target.</p>
  {/if}
</section>
