<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import CrownIcon from '@lucide/svelte/icons/crown'
  import type { Snippet } from 'svelte'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import HatchTrack, { type TrackMarker } from '$lib/components/HatchTrack.svelte'
  import PillSelect from '$lib/components/PillSelect.svelte'
  import { crownStatus, type Standing, todaysStandings } from '$lib/crowns'
  import { dayWord, formatCountdown, formatNumber, formatNumberDown, formatPercent, formatShare, memberLabel, roundDays } from '$lib/format'
  import { memberColors, OTHER_COLOR, PALETTE_SIZE } from '$lib/member-colors'
  import { expand } from '$lib/motion'
  import { type PersonalScope, personalGoals, sharedPeriodLabel } from '$lib/personal-goals'
  import { componentShares, creditEntries, type GoalProgress, memberScores } from '$lib/progress'
  import { cn } from '$lib/utils'

  const PODIUM_SIZE = 3
  const SCOPE_KEY = 'tally-up:personal-goal-scope'
  const CONTRIBUTION_ID = 'contribution'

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
  $effect(() => {
    try {
      localStorage.setItem(SCOPE_KEY, scope)
    } catch {}
  })
  let openId = $state<string | null>(null)

  // A day's share of the goal is small, so it needs more precision than the leaderboard's one decimal.
  const dailyShare = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 })
  const formatDailyShare = (n: number) => dailyShare.format(n)

  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const nameOf = (id: string) => memberLabel(membersById, id, userId)
  const targets = $derived(personalGoals(group, goal, userId, now, scope))
  const sharedPeriod = $derived(sharedPeriodLabel(goal.components))
  const scopeOptions = $derived<{ value: PersonalScope; label: string }[]>([
    { value: 'period', label: sharedPeriod ? sharedPeriod[0].toUpperCase() + sharedPeriod.slice(1) : 'This period' },
    { value: 'goal', label: 'Overall' },
  ])
  const standings = $derived(todaysStandings(goal, progress.today))
  const shares = $derived(componentShares(goal.components))
  const groupProgress = $derived(new Map(progress.components.map((c) => [c.component.id, c])))
  const scores = $derived(memberScores(group.members, goal.components, creditEntries(goal)))

  // Everyone else who has a chart color gets a tick on each bar; your own position is the bar's fill.
  const colors = $derived(memberColors(group.members, scores))
  const others = $derived(
    [...colors].filter(([id, color]) => id !== userId && color !== OTHER_COLOR).map(([id, color]) => ({ id, color, name: nameOf(id) })),
  )
  const othersLogged = $derived(
    new Map(others.map(({ id }) => [id, new Map(personalGoals(group, goal, id, now, scope).map((t) => [t.component.id, t.logged]))])),
  )
  const todayContribution = (id: string) => standings.overall.find((place) => place.userIds.includes(id))?.contribution ?? 0
  const totalContribution = (id: string) => scores.find((s) => s.member.id === id)?.contribution ?? 0

  const contribution = $derived.by(() => {
    const members = group.members.length
    if (scope === 'goal') return { label: 'Contribution', of: totalContribution, target: 1 / members, format: formatShare }
    const remaining = Math.max(0, 1 - progress.overallFraction)
    const target = progress.daysLeft > 0 ? remaining / progress.daysLeft / members : 0
    return { label: 'Contribution today', of: todayContribution, target, format: formatDailyShare }
  })

  const markers = (valueOf: (id: string) => number, target: number, format: (n: number) => string): TrackMarker[] =>
    others.flatMap(({ id, color, name }) => {
      const value = valueOf(id)
      return value > 0 ? [{ id, color, value: value / target, label: `${name} ${format(value)}` }] : []
    })

  const crownFormat = (componentId: string) => (contribution: number) => {
    const component = goal.components.find((c) => c.id === componentId)!
    return formatAmount((contribution / shares.get(componentId)!) * component.target, component.unit)
  }

  function podium(places: Standing[]) {
    const ranked: { id: string; rank: number; contribution: number }[] = []
    for (const { userIds, contribution } of places) {
      if (ranked.length >= PODIUM_SIZE) break
      const rank = ranked.length + 1
      ranked.push(...userIds.map((id) => ({ id, rank, contribution })))
    }
    return ranked
  }

  const leads = (places: Standing[]) => places[0]?.userIds.length === 1 && places[0].userIds[0] === userId

  function paceText(daysAhead: number): string {
    const days = roundDays(daysAhead)
    return `${formatNumber(days)} ${dayWord(days)} ${daysAhead >= 0 ? 'ahead of' : 'behind'} pace`
  }
</script>

{#snippet row(title: string, note: string | null, mine: string, target: string, fraction: number, rowMarkers: TrackMarker[], footer: Snippet)}
  <li class="flex flex-col gap-2 py-3">
    <div class="flex items-baseline justify-between gap-3">
      <span class="min-w-0 text-sm font-medium">
        {title}
        {#if note}<span class="font-normal text-muted-foreground">{note}</span>{/if}
      </span>
      <span class="tabular shrink-0 text-sm">
        <span class={cn('text-base font-semibold', fraction >= 1 && 'text-highlight')}>{mine}</span>
        <span class="text-muted-foreground">/ {target}</span>
      </span>
    </div>
    <HatchTrack
      value={fraction}
      expected={scope === 'goal' && progress.phase === 'active' ? progress.elapsedFraction : null}
      expectedLabel="Where you should be today"
      markers={rowMarkers}
      label="Your {title.toLowerCase()} progress"
      size="sm"
    />
    {@render footer()}
  </li>
{/snippet}

{#snippet crownLine(id: string, places: Standing[], format: (n: number) => string, trailing: string)}
  {@const open = places.length > 0 && openId === id}
  <button
    type="button"
    class="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-muted-foreground transition-colors enabled:hover:bg-accent"
    aria-expanded={places.length ? open : undefined}
    disabled={!places.length}
    onclick={() => (openId = open ? null : id)}
  >
    <span
      class={cn('grid size-5 shrink-0 place-items-center rounded-full', leads(places) ? 'bg-highlight text-highlight-foreground' : 'bg-secondary')}
      aria-label={leads(places) ? 'You hold the crown' : 'Crown'}
    >
      <CrownIcon class="size-3" />
    </span>
    <span class="min-w-0 flex-1">{crownStatus(places, userId, nameOf, format) ?? 'No logs yet today'}</span>
    <span class="tabular shrink-0">{trailing}</span>
    {#if places.length}
      <ChevronDownIcon class={cn('size-3.5 shrink-0 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
    {/if}
  </button>
  {#if open}
    <ol class="flex flex-col gap-1.5 pb-1 pl-7" aria-label="Top {PODIUM_SIZE} today" transition:expand>
      {#each podium(places) as place (place.id)}
        <li class={cn('flex items-center gap-3 text-sm', place.id === userId && 'font-medium')}>
          <span class="tabular w-3 text-xs text-muted-foreground">{place.rank}</span>
          <span class="min-w-0 flex-1 truncate">{nameOf(place.id)}</span>
          <span class="tabular shrink-0 text-muted-foreground">{format(place.contribution)}</span>
        </li>
      {/each}
    </ol>
  {/if}
{/snippet}

{#snippet groupLine(left: string, right: string)}
  <p class="flex justify-between gap-3 text-xs text-muted-foreground">
    <span class="tabular">{left}</span>
    <span class="tabular">{right}</span>
  </p>
{/snippet}

<section class="rise-in rounded-card bg-card p-4 [animation-delay:60ms] sm:p-5" aria-labelledby="your-progress-heading">
  <div class="flex items-center justify-between gap-3">
    <h2 id="your-progress-heading" class="font-semibold tracking-tight">Your progress</h2>
    <PillSelect bind:value={scope} options={scopeOptions} label="Progress period" size="sm" />
  </div>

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
          {@render crownLine(CONTRIBUTION_ID, standings.overall, formatShare, `${formatCountdown(crownsCloseIn)} left`)}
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
        markers(contribution.of, contribution.target, contribution.format),
        contributionFooter,
      )}
    {/if}

    {#each targets as target (target.component.id)}
      {@const component = target.component}
      {@const groupItem = groupProgress.get(component.id)!}
      {@const format = (n: number) => formatAmount(n, component.unit)}
      {#snippet activityFooter()}
        {#if scope === 'period'}
          {@render crownLine(component.id, standings.byComponent.get(component.id) ?? [], crownFormat(component.id), `${formatCountdown(target.msLeft)} left`)}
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
        markers((id) => othersLogged.get(id)?.get(component.id) ?? 0, target.target, format),
        activityFooter,
      )}
    {/each}
  </ul>

  {#if scope === 'period' && targets.length === 0}
    <p class="pt-3 pb-1 text-sm text-muted-foreground">The group has hit every activity target.</p>
  {/if}
</section>
