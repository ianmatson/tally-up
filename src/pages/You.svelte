<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import type { Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import FeedList from '$lib/components/FeedList.svelte'
  import MemberHonors from '$lib/components/MemberHonors.svelte'
  import GoalArc from '$lib/components/you/GoalArc.svelte'
  import GroupBreakdown from '$lib/components/you/GroupBreakdown.svelte'
  import ShareCard from '$lib/components/you/ShareCard.svelte'
  import { badgeFor } from '$lib/commissioner'
  import { crownTallies } from '$lib/crowns'
  import { formatDate } from '$lib/format'
  import { creditEntries, goalProgress, memberScores } from '$lib/progress'
  import { isCalendarMonth, trainingLog } from '$lib/scorecard'

  let { group, goal, now, user, onOpen }: {
    group: GroupDetail
    goal: GoalDetail | null
    now: Date
    user: User
    onOpen: (entry: Entry, focusComposer: boolean) => void
  } = $props()

  const progress = $derived(goal && goalProgress(goal, group.timezone, now))
  const member = $derived(group.members.find((m) => m.id === user.id))
  const started = $derived(!!goal && !!progress && progress.phase !== 'upcoming' && goal.components.length > 0)
  const entries = $derived(goal?.entries.filter((e) => e.userId === user.id && e.date >= goal.startDate && e.date <= goal.endDate) ?? [])
  const scores = $derived(goal && started ? memberScores(group.members, goal.components, creditEntries(goal)) : [])
  const log = $derived(goal && progress && started ? trainingLog(goal, user.id, group.members.length, progress.today) : null)
  const month = $derived(!!goal && isCalendarMonth(goal.startDate, goal.endDate))
  const badge = $derived(badgeFor(group, user.id, now))
  const tally = $derived(goal && progress && started ? crownTallies(goal, progress.today).get(user.id) : undefined)
</script>

<div class="mx-auto max-w-xl lg:max-w-none">
  <div class="rise-in pt-4 pb-4">
    <h1 class="page-title">You</h1>
    {#if goal && progress}
      <p class="mt-1 flex gap-1.5 text-sm text-muted-foreground">
        <span class="min-w-0 truncate">{goal.name}</span>
        <span class="tabular shrink-0">
          ·
          {#if progress.phase === 'upcoming'}starts {formatDate(goal.startDate)}
          {:else if progress.phase === 'finished'}ended {formatDate(goal.endDate)}
          {:else}day {progress.dayNumber} of {progress.totalDays}{/if}
        </span>
      </p>
    {/if}
  </div>
  {#if !goal || !progress || !member || !log?.days.length}
    <p class="rounded-card bg-card px-5 py-8 text-center text-sm text-muted-foreground">
      {#if !goal}Your group has no current goal.
      {:else if !member}Join this group to see your share.
      {:else if !goal.components.length}This goal has no activities yet.
      {:else}Your progress will appear when the challenge starts.{/if}
    </p>
  {:else}
    <div class="grid items-start gap-3 lg:grid-cols-2 lg:gap-4">
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:gap-4">
        <ShareCard {group} {goal} userId={user.id} {progress} {now} {month} />
        {#if group.members.length > 1}
          <GroupBreakdown {scores} {progress} {group} userId={user.id} />
        {/if}
      </div>
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:gap-4">
        {#key goal.id}
          <GoalArc {goal} {log} {progress} {month} />
        {/key}
        {#if progress.phase === 'finished'}
          <a href="/g/{group.id}" class="flex items-center justify-between rounded-card bg-card p-4 text-sm font-medium transition-colors hover:bg-accent sm:px-5">
            See the challenge recap <ChevronRightIcon class="size-4 text-muted-foreground" />
          </a>
        {/if}
        {#if tally || group.achievementsEnabled || badge}
          <section class="flex flex-col gap-3" aria-label="Crowns and titles">
            <h2 class="px-1 pt-2 font-semibold tracking-tight">Crowns and titles</h2>
            <MemberHonors {member} {group} {goal} {tally} today={progress.today} {now} userId={user.id} class="rounded-card bg-card p-4 sm:p-5 [&_li]:bg-secondary" />
          </section>
        {/if}
        <section class="flex flex-col gap-3" aria-label="Your activity">
          <h2 class="px-1 pt-2 font-semibold tracking-tight">Your activity</h2>
          {#if entries.length}
            <FeedList {group} {goal} {entries} {now} {user} {onOpen} />
          {:else}
            <p class="rounded-card bg-card p-5 text-sm text-muted-foreground">No activity yet. Tap + to log your first tally.</p>
          {/if}
        </section>
      </div>
    </div>
  {/if}
</div>
