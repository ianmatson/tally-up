<script lang="ts">
  import { flip } from 'svelte/animate'
  import { quintOut } from 'svelte/easing'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import MemberHonors from '$lib/components/MemberHonors.svelte'
  import MemberNameLine from '$lib/components/MemberNameLine.svelte'
  import { formatAmount, unitPlural } from '$shared/units'
  import MaximizeIcon from '@lucide/svelte/icons/maximize'
  import MinimizeIcon from '@lucide/svelte/icons/minimize'
  import ArrowLeftRightIcon from '@lucide/svelte/icons/arrow-left-right'
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down'
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GoalDetail, GroupDetail, User } from '$shared/api'
  import PillTabs from '$lib/components/PillTabs.svelte'
  import ProgressChart, { type ChartMode } from '$lib/components/ProgressChart.svelte'
  import UserAvatar from '$lib/components/UserAvatar.svelte'
  import { Button } from '$lib/components/ui/button'
  import PillSelect from '$lib/components/PillSelect.svelte'
  import ScoreEquivalents from '$lib/components/ScoreEquivalents.svelte'
  import { formatFineShare, formatNumber, formatPercent, formatMultiplier, formatPoints, formatShare, memberLabel } from '$lib/format'
  import { chartFocus, gapEquivalents, MOVEMENT_DAYS, rankMovement } from '$lib/standings'
  import { daysBetween } from '$shared/dates'
  import {
    componentShares,
    creditedTotals,
    cumulativeByMember,
    dateRange,
    periodRange,
    rankBy,
  } from '$lib/progress'
  import { describeGap, describePosition, evenLine, leaderboardScores, memberStreaks, STREAK_FROM, STREAK_MAX, streakMultiplier } from '$lib/streaks'
  import { crownTallies } from '$lib/crowns'
  import { memberColors } from '$lib/member-colors'
  import { expand, prefersReducedMotion, resize } from '$lib/motion'
  import { cn } from '$lib/utils'

  const OVERALL = 'overall'
  const VISIBLE_ROWS = 10
  const MIN_SHARE_SCALE = 0.01
  const TIE = 1e-6
  const CHART_MODES: { value: ChartMode; label: string }[] = [
    { value: 'value', label: 'Totals' },
    { value: 'rank', label: 'Places' },
  ]

  let { group, goal, today, now, user }: { group: GroupDetail; goal: GoalDetail | null; today: string; now: Date; user: User } = $props()

  let view = $state(OVERALL)
  let expanded = $state<string | null>(null)
  let hovered = $state<string | null>(null)
  let showAllRows = $state(false)
  let list = $state<HTMLElement>()
  let showScoring = $state(false)
  let chartDialog = $state<HTMLDialogElement>()
  let chartDialogOpen = $state(false)
  let fullscreenChartHeight = $state(0)
  let chartMode = $state<ChartMode>('value')
  /** Which activity the viewer's catch-up sentence is worded in. Tapping the amount moves to the next. */
  let catchUpIndex = $state(0)

  const credited = $derived(goal ? creditedTotals(goal) : [])
  const streaks = $derived(goal ? memberStreaks(goal, group.members, today, group.timezone) : new Map<never, never>())
  const crowns = $derived(goal ? crownTallies(goal, today) : new Map())
  const scores = $derived(goal ? leaderboardScores(goal, group.members, today, group.timezone, { credited, streaks }) : [])
  /** Overall is in points once streaks can add to it. Activity tabs always show the work alone. */
  const inPoints = $derived(!!goal?.streak && view === OVERALL)
  const live = $derived(!!goal && !goal.archived && today >= goal.startDate && today <= goal.endDate)
  const formatScore = (n: number) => (inPoints ? formatPoints(n) : formatShare(n))
  const selectedComponent = $derived(goal?.components.find((c) => c.id === view))
  const rows = $derived(
    rankBy(scores, (s) =>
      selectedComponent ? s.byComponent[selectedComponent.id].contribution / shares.get(selectedComponent.id)! : s.points,
    ),
  )
  const componentTotals = $derived(
    Object.fromEntries(
      (goal?.components ?? []).map((c) => [c.id, scores.reduce((sum, s) => sum + s.byComponent[c.id].amount, 0)]),
    ),
  )
  const colors = $derived(memberColors(group.members, scores))
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const visibleRows = $derived.by(() => {
    if (showAllRows || rows.length <= VISIBLE_ROWS + 1) return rows
    const top = rows.slice(0, VISIBLE_ROWS)
    const me = rows.find((r) => r.item.member.id === user.id)
    return me && !top.includes(me) ? [...top, me] : top
  })
  const memberColor = (memberId: string) => colors.get(memberId)!

  const days = $derived.by(() => {
    if (!goal) return []
    const { start, end } = periodRange(goal, today, 'all')
    return dateRange(start, end)
  })
  const shares = $derived(componentShares(goal?.components ?? []))
  const chartSeries = $derived.by(() => {
    const valueOf = (day: (typeof credited)[number]) =>
      selectedComponent ? (day.componentId === selectedComponent.id ? day.amount : 0) : day.contribution * (streaks.get(day.userId)?.multiplierOn(day.date) ?? 1)
    const totals = cumulativeByMember(group.members, credited, days, valueOf)
    return group.members.map((m) => ({
      id: m.id,
      name: memberLabel(membersById, m.id, user.id),
      color: memberColor(m.id),
      values: totals.get(m.id) ?? [],
    }))
  })
  const evenShare = $derived.by(() => {
    if (!goal || days.length === 0) return null
    if (goal.streak && !selectedComponent) return evenLine(goal.streak, days)
    const groupTarget = selectedComponent ? selectedComponent.target : 1
    const share = groupTarget / group.members.length
    const goalDays = daysBetween(goal.startDate, goal.endDate) + 1
    return days.map((_, i) => (share * (i + 1)) / goalDays)
  })
  const chartFormat = (n: number) => (selectedComponent ? formatNumber(n) : formatScore(n))
  const chartLabel = $derived(
    `Cumulative ${selectedComponent ? `${selectedComponent.name.toLowerCase()} (${unitPlural(selectedComponent.unit)})` : inPoints ? 'points' : 'share of the goal'} by member`,
  )

  const movement = $derived(rankMovement(chartSeries))
  const focusIds = $derived(chartFocus(rows.map((r) => r.item.member.id), user.id))
  const evenToday = $derived(evenShare ? evenShare[evenShare.length - 1] / (selectedComponent?.target ?? 1) : 0)
  // Bars share one scale, so their lengths compare across rows. It stretches to the even share while everyone is short of it.
  const barScale = $derived(Math.max(rows[0]?.value ?? 0, evenToday, Number.EPSILON))
  const myRow = $derived(rows.find((r) => r.item.member.id === user.id))

  /** A gap in the ranking's own terms: an amount on an activity tab, a share of the goal overall. */
  const formatGap = (gap: number) =>
    selectedComponent ? formatAmount(gap * selectedComponent.target, selectedComponent.unit) : inPoints ? formatPoints(gap) : formatFineShare(gap)

  /** Where a row stands against its nearest rival: the member ahead, or the one behind for whoever leads. */
  function rivalry(row: (typeof rows)[number]): string | null {
    const i = rows.indexOf(row)
    const ahead = rows[i - 1]
    const behind = rows[i + 1]
    const name = (r: (typeof rows)[number]) => memberLabel(membersById, r.item.member.id, user.id)
    if (row.value < TIE) return null
    if (ahead && ahead.value - row.value < TIE) return `Tied with ${name(ahead)}`
    if (behind && row.value - behind.value < TIE) return `Tied with ${name(behind)}`
    if (ahead) return `${formatGap(ahead.value - row.value)} behind ${name(ahead)}`
    return behind ? `${formatGap(row.value - behind.value)} ahead of ${name(behind)}` : null
  }

  /** How another member's row compares with the viewer's. */
  function versusYou(row: (typeof rows)[number]): string | null {
    if (!myRow || row === myRow || (row.value < TIE && myRow.value < TIE)) return null
    const gap = row.value - myRow.value
    return Math.abs(gap) < TIE ? 'Level with you' : `${formatGap(Math.abs(gap))} ${gap > 0 ? 'ahead of' : 'behind'} you`
  }

  // Only overall: on an activity tab the gap already reads as an amount of that activity.
  const catchUp = $derived.by(() => {
    const i = myRow ? rows.indexOf(myRow) : -1
    const ahead = rows[i - 1]
    if (!goal || goal.archived || selectedComponent || !myRow || !ahead || today > goal.endDate) return null
    const options = gapEquivalents((ahead.value - myRow.value) / (streaks.get(user.id)?.multiplier ?? 1), goal.components, shares, new Map(Object.entries(componentTotals)))
    return options.length ? { name: memberLabel(membersById, ahead.item.member.id, user.id), options } : null
  })

  const streakShown = (id: string) => {
    const days = streaks.get(id)?.days ?? 0
    return live && days >= STREAK_FROM ? days : 0
  }

  const streakStatus = $derived.by(() => {
    const mine = streaks.get(user.id)
    if (!mine) return ''
    const position = mine.position
    const share = !goal || !position ? '' : position.ahead < 0 ? ` To reach today's line: ${describeGap(goal, -position.ahead)}.` : ` You are ${describePosition(position).toLowerCase()}.`
    const days = `${mine.days} ${mine.days === 1 ? 'day' : 'days'}`
    if (mine.multiplier > 1) return `Your streak is ${days}. Today's logs earn ${formatMultiplier(mine.multiplier)}.${share}`
    if (mine.days >= STREAK_FROM) return `Your streak is ${days}. Tomorrow's logs earn ${formatMultiplier(streakMultiplier(mine.days))}.${share}`
    return mine.days ? `Your streak is ${days}. At ${STREAK_FROM} your logs start to earn more.${share}` : `End ${STREAK_FROM} days in a row on or ahead of the even share line to earn more for your logs.${share}`
  })

  const viewOptions = $derived([
    { value: OVERALL, label: 'Overall' },
    ...(goal?.components.map((c) => ({ value: c.id, label: c.name })) ?? []),
  ])
</script>

{#snippet chartHeader(headingId: string, fullscreen: boolean)}
  {@const action = fullscreen ? 'Exit fullscreen' : 'View fullscreen'}
  <div class="mb-3 flex items-center justify-between gap-3">
    <div class="min-w-0">
      <h2 id={headingId} class="font-semibold tracking-tight">Progress over time</h2>
    </div>
    <div class="flex items-center gap-2">
      {#if fullscreen}
        <PillSelect bind:value={view} options={viewOptions} label="Ranking" size="sm" portalTo={chartDialog} />
      {/if}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="-my-1 -mr-2 shrink-0"
        aria-label={action}
        title={action}
        onclick={() => {
          if (!chartDialog) return
          if (fullscreen) {
            chartDialog.close()
          } else {
            chartDialog.showModal()
            chartDialogOpen = true
          }
        }}
      >
        {#if fullscreen}<MinimizeIcon />{:else}<MaximizeIcon />{/if}
      </Button>
    </div>
  </div>
{/snippet}

{#snippet chartModes()}
  <div class="mb-3 flex items-center justify-between gap-3">
    <!-- A ranking of one has no places to trade. -->
    {#if group.members.length > 1}<PillTabs bind:value={chartMode} options={CHART_MODES} label="Chart" />{/if}
    <span class="ml-auto min-w-0 truncate text-right text-xs text-muted-foreground">
      {#if chartMode === 'rank'}Place in the ranking
      {:else}{selectedComponent ? `${selectedComponent.name} (${unitPlural(selectedComponent.unit)})` : inPoints ? 'Points' : 'Share of goal'}{/if}
    </span>
  </div>
{/snippet}

{#snippet chart(height?: number)}
  <ProgressChart
    {days}
    series={chartSeries}
    reference={evenShare}
    format={chartFormat}
    minScale={selectedComponent ? 1 : MIN_SHARE_SCALE}
    label={chartLabel}
    focusId={hovered ?? expanded}
    highlightId={user.id}
    {height}
    mode={chartMode}
    labelIds={focusIds}
  />
{/snippet}

{#snippet chartLegend()}
  {#if chartMode === 'rank'}
    <p class="mt-2.5 text-xs text-muted-foreground">Where everyone stood at the end of each day</p>
  {:else if evenShare}
    <p class="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
      <span class="w-4 border-t-[1.5px] border-dashed border-muted-foreground"></span>
      Even share if everyone does an equal part
    </p>
  {/if}
{/snippet}

<div class="mx-auto max-w-2xl">
  <div class="rise-in pt-4 pb-5">
    <div class="flex items-center justify-between gap-3">
      <h1 class="page-title">Leaderboard</h1>
      {#if goal}
        <PillSelect bind:value={view} options={viewOptions} label="Ranking" />
      {/if}
    </div>
    {#if goal}<p class="mt-0.5 truncate text-sm text-muted-foreground">{goal.name}{goal.archived ? ' · past goal' : ''}</p>{/if}
  </div>

  {#if !goal}
    <EmptyState>The leaderboard starts when the group has a goal.</EmptyState>
  {:else}
    {#if days.length > 0}
      <section class="rise-in mb-3 rounded-card bg-card shadow-card p-4 sm:p-5" aria-labelledby="chart-heading">
        {@render chartHeader('chart-heading', false)}
        {@render chartModes()}
        {@render chart()}
        {@render chartLegend()}
      </section>
      <dialog
        bind:this={chartDialog}
        onclose={() => (chartDialogOpen = false)}
        aria-labelledby="fullscreen-chart-heading"
        class="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-card text-card-foreground"
      >
        <div class="flex h-full flex-col p-4 sm:p-5">
          {@render chartHeader('fullscreen-chart-heading', true)}
          {@render chartModes()}
          <div class="min-h-[232px] flex-1" bind:clientHeight={fullscreenChartHeight}>
            {#if chartDialogOpen}
              {@render chart(fullscreenChartHeight || undefined)}
            {/if}
          </div>
          {@render chartLegend()}
        </div>
      </dialog>
    {/if}

    <p class="mb-1.5 flex justify-between px-4 text-xs text-muted-foreground" aria-hidden="true">
      <span>Member</span>
      <span class="pr-7">{selectedComponent ? `Share of ${selectedComponent.name.toLowerCase()} target` : inPoints ? 'Points' : 'Share of goal'}</span>
    </p>
    <ol class="rise-in flex flex-col gap-2" bind:this={list}>
      {#each visibleRows as row (row.item.member.id)}
        {@const member = row.item.member}
        {@const isMe = member.id === user.id}
        {@const isOpen = expanded === member.id}
        {@const moved = movement.get(member.id) ?? 0}
        <li
          animate:flip={{ duration: prefersReducedMotion() ? 0 : 520, easing: quintOut }}
          class={cn('overflow-hidden rounded-card bg-card shadow-card', isMe && 'ring-2 ring-highlight ring-inset')}
          onpointerenter={() => (hovered = member.id)}
          onpointerleave={() => (hovered = null)}
        >
          <button
            class="flex w-full items-center gap-3 px-4 py-3.5 text-left outline-none transition-colors duration-200 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.05]"
            aria-expanded={isOpen}
            onclick={() => (expanded = isOpen ? null : member.id)}
          >
            <span class="flex w-5 shrink-0 flex-col items-center gap-0.5">
              <span class="tabular text-sm font-semibold text-muted-foreground">{row.rank}</span>
              {#if moved}
                <span
                  class={cn('tabular flex items-center text-[10px] leading-none font-semibold', moved > 0 ? 'text-foreground' : 'text-muted-foreground')}
                  title="{moved > 0 ? 'Up' : 'Down'} {Math.abs(moved)} in the last {MOVEMENT_DAYS} days"
                >
                  {#if moved > 0}<ArrowUpIcon class="size-2.5" strokeWidth={3} aria-hidden="true" />{:else}<ArrowDownIcon class="size-2.5" strokeWidth={3} aria-hidden="true" />{/if}{Math.abs(moved)}
                  <span class="sr-only">{moved > 0 ? 'up' : 'down'} {Math.abs(moved)} {Math.abs(moved) === 1 ? 'place' : 'places'} in the last {MOVEMENT_DAYS} days</span>
                </span>
              {/if}
            </span>
            <UserAvatar name={member.name} avatarUrl={member.avatarUrl} tone={isMe ? 'highlight' : 'muted'} />
            <div class="flex min-w-0 flex-1 flex-col gap-1.5">
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <MemberNameLine {member} label={member.name} crowns={crowns.get(member.id)?.total} streak={streakShown(member.id)} showTitle={!!group.achievementsEnabled} class="text-sm" />
                  {#if isMe}<span class="sr-only">(you)</span>{/if}
                </div>
                <div class="shrink-0 text-right">
                  <div class="tabular font-semibold">{formatScore(row.value)}</div>
                  {#if !inPoints}<span class="sr-only">of the {selectedComponent ? `${selectedComponent.name} target` : 'goal'}</span>{/if}
                </div>
              </div>
              <!-- The bar is the row's legend for the chart: same color as the member's line. -->
              <div class="relative h-1.5" aria-hidden="true">
                <div class="absolute inset-0 overflow-hidden rounded-full bg-secondary">
                  <div class="rank-bar h-full rounded-full" style="width: {(row.value / barScale) * 100}%; background: {memberColor(member.id)}"></div>
                </div>
                {#if evenToday > 0 && goal && !goal.archived && today <= goal.endDate}
                  <div
                    class="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_0_1.5px_var(--card)]"
                    style="left: {(evenToday / barScale) * 100}%"
                    title="An even share so far"
                  ></div>
                {/if}
              </div>
              {#if inPoints && row.item.bonus > TIE}
                <p class="tabular text-xs text-muted-foreground">{formatShare(row.item.contribution)} of goal + {formatPoints(row.item.bonus)} streak</p>
              {/if}
              {#if isMe && rivalry(row)}<p class="text-xs text-muted-foreground">{rivalry(row)}</p>{/if}
            </div>
            <ChevronDownIcon class={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-180')} />
          </button>
          {#if isOpen}
            <div class="pb-3" transition:expand>
              {#if isMe && inPoints && live}
                <p class="mx-3 mb-3 px-1 text-sm text-muted-foreground">{streakStatus}</p>
              {/if}
              {#if isMe ? catchUp : versusYou(row)}
                <p class="mx-3 mb-3 px-1 text-sm text-muted-foreground">
                  {#if isMe && catchUp}
                    {@const option = catchUp.options[catchUpIndex % catchUp.options.length]}
                    {@const amount = formatAmount(Math.ceil(option.amount * 10) / 10, option.component.unit)}
                    To pass {catchUp.name}, log more than
                    {#if catchUp.options.length > 1}
                      <button
                        type="button"
                        class="tabular inline-flex items-center gap-1 rounded-full bg-secondary py-0.5 pr-2 pl-2.5 align-baseline font-medium text-foreground transition-colors hover:bg-accent"
                        title="Show another activity"
                        onclick={() => catchUpIndex++}
                      >
                        {amount}<span class="sr-only">. Show another activity</span>
                        <ArrowLeftRightIcon class="size-3 text-muted-foreground" aria-hidden="true" />
                      </button>
                    {:else}
                      <span class="tabular font-medium text-foreground">{amount}</span>
                    {/if}
                    of {option.component.name.toLowerCase()}.
                  {:else}
                    {versusYou(row)}
                  {/if}
                </p>
              {/if}
              <table class="mx-3 mb-3 block rounded-[14px] bg-secondary/60 px-4 py-3 text-sm">
                <tbody class="grid grid-cols-[minmax(5.5rem,1fr)_minmax(0,auto)_auto_auto] items-baseline gap-x-3 gap-y-2">
                  <tr class="contents text-xs text-muted-foreground">
                    <th scope="col" class="text-left font-normal">Activity</th>
                    <th scope="col" class="text-right font-normal">Logged</th>
                    <th scope="col" class="text-right font-normal">Of group</th>
                    <th scope="col" class="text-right font-normal">Of goal</th>
                  </tr>
                  {#each goal.components as component (component.id)}
                    {@const part = row.item.byComponent[component.id]}
                    {@const total = componentTotals[component.id]}
                    <tr class="contents">
                      <th scope="row" class="truncate text-left font-normal">{component.name}</th>
                      <td class="tabular text-right text-muted-foreground">{formatAmount(part.amount, component.unit)}</td>
                      <td class="tabular text-right text-muted-foreground">{total > 0 ? formatPercent(part.amount / total) : '–'}</td>
                      <td class="tabular text-right font-medium">{formatShare(part.contribution)}</td>
                    </tr>
                  {/each}
                  {#if goal.streak}
                    <tr class="contents">
                      <th scope="row" colspan="3" class="col-span-3 text-left font-normal">Streak bonus <span class="text-muted-foreground">(leaderboard only)</span></th>
                      <td class="tabular text-right font-medium">{formatPoints(row.item.bonus)}</td>
                    </tr>
                  {/if}
                </tbody>
              </table>
              <div class="mx-3"><MemberHonors {member} {group} {goal} tally={crowns.get(member.id)} {today} {now} userId={user.id} /></div>
            </div>
          {/if}
        </li>
      {/each}
    </ol>
    {#if visibleRows.length < rows.length}
      <Button variant="secondary" class="mt-3 w-full" onclick={() => resize(list, () => (showAllRows = true))}>Show all {rows.length} members</Button>
    {/if}

    <section class="mt-6 rounded-card bg-card shadow-card px-5 py-3">
      <button
        type="button"
        class="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-2 text-left font-semibold tracking-tight transition-colors hover:bg-accent"
        aria-expanded={showScoring}
        onclick={() => (showScoring = !showScoring)}
      >
        How scoring works
        <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', showScoring && 'rotate-180')} />
      </button>
      {#if showScoring}
        <div transition:expand>
          <p class="pt-1 text-sm text-muted-foreground">
            Each activity is a fixed share of the goal, and logs past an activity's target do not count. Overall shows your {goal.streak
              ? 'points: one for each percent of the goal, plus your streak bonus'
              : 'share of the goal'}. An activity tab shows your share of that activity's target.
          </p>
          {#if goal.streak}
            <p class="pt-3 text-sm text-muted-foreground">
              Your streak is the days in a row you end on or ahead of an even share of the goal so far, the dashed line on the chart.
              Any activities count and extra work carries over, so you can skip one you cannot do or rest when you are ahead. End a
              day behind the line and it starts over. If you joined partway, your line starts that day. Bonus points do not count toward being ahead. After {STREAK_FROM} days your logs earn {formatMultiplier(streakMultiplier(STREAK_FROM))}, rising each day to {formatMultiplier(streakMultiplier(STREAK_MAX))} at
              {STREAK_MAX}. The bonus never moves the group's progress, and crowns ignore it.
            </p>
          {/if}
          <dl class="mt-3 flex flex-col divide-y pb-2 text-sm">
            {#each goal.components as component (component.id)}
              <div class="flex items-baseline justify-between gap-3 py-2.5">
                <dt class="font-medium">{component.name}</dt>
                <dd class="tabular text-right">
                  {formatShare(shares.get(component.id) ?? 0)} of goal
                  <span class="block text-xs text-muted-foreground">Target {formatAmount(component.target, component.unit)}</span>
                </dd>
              </div>
            {/each}
          </dl>
          {#if goal.components.length > 1}
            <div class="mt-2 border-t pt-3 pb-2"><ScoreEquivalents activities={goal.components} /></div>
          {/if}
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .rank-bar {
    transition: width 700ms var(--ease-out-quint);
  }
</style>
