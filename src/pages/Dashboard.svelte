<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import XIcon from '@lucide/svelte/icons/x'
  import type { CommissionerPin, Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import { addDays, daysBetween, msUntil } from '$shared/dates'
  import FeedList from '$lib/components/FeedList.svelte'
  import PinnedComment from '$lib/components/PinnedComment.svelte'
  import GoalProgressCard from '$lib/components/GoalProgressCard.svelte'
  import GroupTargetsCard from '$lib/components/GroupTargetsCard.svelte'
  import LogCalendar from '$lib/components/LogCalendar.svelte'
  import ChallengeRecap from '$lib/components/ChallengeRecap.svelte'
  import TallyGlyph from '$lib/components/TallyGlyph.svelte'
  import UserAvatar from '$lib/components/UserAvatar.svelte'
  import { Button } from '$lib/components/ui/button'
  import { formatDateRange, formatDays, formatMembers, formatOrdinal } from '$lib/format'
  import { greeting } from '$lib/greeting'
  import { install } from '$lib/install.svelte'
  import { personalGoals } from '$lib/personal-goals'
  import { creditEntries, goalProgress, memberScores, rankBy } from '$lib/progress'
  import { trainingLog } from '$lib/scorecard'
  import { stickyColumn } from '$lib/sticky'

  const MEMBER_STACK = 4

  let { group, goal, now, user, canLog, onOpen, onOpenPin, onShowMembers }: {
    group: GroupDetail
    goal: GoalDetail | null
    now: Date
    user: User
    canLog: boolean
    onOpen: (entry: Entry, focusComposer: boolean) => void
    onOpenPin: (pin: CommissionerPin) => void
    onShowMembers: () => void
  } = $props()

  const progress = $derived(goal ? goalProgress(goal, group.timezone, now) : null)
  const recap = $derived(goal?.archived || progress?.phase === 'finished' || progress?.complete)
  // The overall view lists every activity whenever personal progress applies (active goal, member), so it gates the card.
  const showProgress = $derived(!!goal && !recap && personalGoals(group, goal, user.id, now, 'goal').length > 0)
  const groupDays = $derived(goal && progress ? trainingLog(goal, null, group.members.length, progress.today).days : [])
  const daysToStart = $derived(goal && progress ? daysBetween(progress.today, goal.startDate) : 0)
  const position = $derived.by(() => {
    if (!goal || !progress || progress.phase === 'upcoming') return null
    const ranked = rankBy(memberScores(group.members, goal.components, creditEntries(goal)), (s) => s.contribution)
    const mine = ranked.find((r) => r.item.member.id === user.id)
    if (!mine) return null
    const tied = ranked.filter((r) => r.rank === mine.rank).length > 1
    return `${goal.archived || progress.phase === 'finished' ? 'You finished' : "You're"} ${tied ? 'tied ' : ''}${formatOrdinal(mine.rank)} of ${ranked.length}`
  })
  const goalQueryString = $derived(goal?.archived ? `?goal=${goal.id}` : '')
  const leaderboardHref = $derived(`/g/${group.id}/leaderboard${goalQueryString}`)

  const facts = $derived.by(() => {
    if (!goal || !progress) return []
    if (recap) return [formatDateRange(goal.startDate, goal.endDate)]
    return [goal.name, progress.phase === 'upcoming' ? `starts in ${formatDays(daysToStart)}` : `day ${progress.dayNumber} of ${progress.totalDays}`]
  })
</script>

<div class="mx-auto max-w-xl lg:max-w-none">
  <div class="rise-in pt-4 pb-5">
    <div class="flex items-center justify-between gap-3">
      <h1 class="page-title min-w-0 wrap-anywhere">{recap && goal ? goal.name : greeting(user.name, now)}</h1>
      <button
        type="button"
        class="flex shrink-0 items-center gap-2 rounded-full bg-card py-1 pr-3 pl-1 text-xs font-medium transition-colors hover:bg-accent"
        aria-label="Show {formatMembers(group.members.length)}"
        onclick={onShowMembers}
      >
        <span class="flex -space-x-1">
          {#each group.members.slice(0, MEMBER_STACK) as member (member.id)}
            <span class="rounded-full ring-2 ring-card">
              <UserAvatar name={member.name} avatarUrl={member.avatarUrl} size="sm" tone={member.id === user.id ? 'highlight' : 'muted'} />
            </span>
          {/each}
        </span>
        <span class="tabular">{group.members.length}</span>
      </button>
    </div>
    {#if goal}
      <p class="dot-list mt-1 text-sm text-muted-foreground">
        {#each facts as fact, i (i)}<span>{fact}</span>{/each}
        {#if position}<span><a href={leaderboardHref} class="font-medium text-foreground underline-offset-2 hover:underline">{position}</a></span>{/if}
      </p>
    {/if}
  </div>

  {#if install.showTip && !recap}
    <div class="rise-in mb-3 flex items-center gap-3 rounded-2xl bg-card py-2.5 pr-2 pl-4 text-sm">
      <TallyGlyph class="size-5 shrink-0" />
      <p class="min-w-0 flex-1">Add Tally Up to your Home Screen for one-tap logging.</p>
      {#if install.promptEvent}
        <Button size="sm" onclick={() => install.promptInstall()}>Install</Button>
      {:else}
        <Button size="sm" variant="secondary" href="/settings#install">How</Button>
      {/if}
      <button
        type="button"
        class="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        aria-label="Dismiss"
        onclick={() => install.dismissTip()}
      >
        <XIcon class="size-4" />
      </button>
    </div>
  {/if}

  <PinnedComment {group} {now} {user} onOpen={onOpenPin} class="mb-3" />

  {#if !goal || !progress}
    <section class="rise-in rounded-card bg-card shadow-card p-6">
      <div class="mb-4 grid size-12 place-items-center rounded-full bg-highlight text-highlight-foreground">
        <TallyGlyph class="size-6" />
      </div>
      <h2 class="text-lg font-semibold tracking-tight">No goal yet</h2>
      <p class="mt-1 text-sm text-muted-foreground">
        {group.isAdmin
          ? 'Set the first goal for your group: a time period and the things you want to do together.'
          : 'The group admin has not set a goal yet. You will see it here as soon as they do.'}
      </p>
      {#if group.isAdmin}<Button href="/g/{group.id}/admin" class="mt-5">Create a goal</Button>{/if}
    </section>
  {:else}
    {#if goal.archived}
      <a href="/g/{group.id}" class="mb-3 flex items-center justify-between rounded-2xl bg-secondary px-4 py-3 text-sm">
        <span class="text-muted-foreground">You are looking at a past goal.</span>
        <span class="flex items-center gap-1 font-medium">Current goal <ChevronRightIcon class="size-4" /></span>
      </a>
    {/if}

    <div class="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-4">
      <div class="flex flex-col gap-3 lg:sticky lg:gap-4" {@attach stickyColumn}>
        {#if recap}
          {#key goal.id}
            <ChallengeRecap {group} {goal} {progress} userId={user.id} />
          {/key}
        {/if}
        <GoalProgressCard {goal} {progress} {daysToStart} breakdown={!recap && !showProgress} />
        {#if showProgress}
          <GroupTargetsCard {group} {goal} {progress} userId={user.id} {now} crownsCloseIn={msUntil(addDays(progress.today, 1), group.timezone, now)} />
        {/if}
        {#if groupDays.length && goal.components.length}
          <section class="rise-in rounded-card bg-card shadow-card p-4 [animation-delay:120ms] sm:p-5" aria-label="Group calendar">
            {#key goal.id}
              <LogCalendar {goal} days={groupDays} {progress} title="Group calendar" detail="popover" />
            {/key}
          </section>
        {/if}
      </div>

      <section class="flex flex-col gap-3 pt-3 lg:pt-0" aria-labelledby="activity-heading">
        <h2 id="activity-heading" class="px-1 font-semibold tracking-tight">Activity</h2>
        {#if goal.entries.length === 0}
          <p class="rounded-card bg-card shadow-card px-5 py-8 text-center text-sm text-muted-foreground">
            {canLog && !goal.archived ? 'Nothing logged yet. Tap + to add the first tally.' : 'Nothing was logged.'}
          </p>
        {:else}
          <FeedList {group} {goal} entries={goal.entries} {now} {user} {onOpen} />
        {/if}
      </section>
    </div>
  {/if}
</div>
