<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import type { Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import FeedList from '$lib/components/FeedList.svelte'
  import PillSelect from '$lib/components/PillSelect.svelte'
  import MemberHonors from '$lib/components/MemberHonors.svelte'
  import GoalArc from '$lib/components/you/GoalArc.svelte'
  import GroupBreakdown from '$lib/components/you/GroupBreakdown.svelte'
  import ShareCard from '$lib/components/you/ShareCard.svelte'
  import { badgeFor } from '$lib/commissioner'
  import { crownTallies } from '$lib/crowns'
  import { formatDate, memberLabel, whose } from '$lib/format'
  import { creditEntries, goalProgress, memberScores } from '$lib/progress'
  import { isCalendarMonth, trainingLog } from '$lib/scorecard'
  import { stickyColumn } from '$lib/sticky'

  let { group, goal, now, user, onOpen }: {
    group: GroupDetail
    goal: GoalDetail | null
    now: Date
    user: User
    onOpen: (entry: Entry, focusComposer: boolean) => void
  } = $props()

  const ME = 'me'
  // Kept with its group, so switching groups goes back to your own page.
  let picked = $state<{ groupId: string; memberId: string } | null>(null)

  const progress = $derived(goal && goalProgress(goal, group.timezone, now))
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const member = $derived((picked?.groupId === group.id && membersById.get(picked.memberId)) || membersById.get(user.id))
  const subjectId = $derived(member?.id ?? user.id)
  /** The member's name while looking at someone else's page. */
  const who = $derived(subjectId === user.id ? null : memberLabel(membersById, subjectId, user.id))
  const activityHeading = $derived(who ? `${whose(who)} activity` : 'Your activity')
  const memberOptions = $derived([
    { value: ME, label: 'You' },
    ...group.members
      .filter((m) => m.id !== user.id)
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({ value: m.id, label: m.name })),
  ])
  const started = $derived(!!goal && !!progress && progress.phase !== 'upcoming' && goal.components.length > 0)
  const entries = $derived(goal?.entries.filter((e) => e.userId === subjectId && e.date >= goal.startDate && e.date <= goal.endDate) ?? [])
  const scores = $derived(goal && started ? memberScores(group.members, goal.components, creditEntries(goal)) : [])
  const log = $derived(goal && progress && started ? trainingLog(goal, subjectId, group.members.length, progress.today) : null)
  const month = $derived(!!goal && isCalendarMonth(goal.startDate, goal.endDate))
  const badge = $derived(badgeFor(group, subjectId, now))
  const tally = $derived(goal && progress && started ? crownTallies(goal, progress.today).get(subjectId) : undefined)
</script>

<div class="mx-auto max-w-xl lg:max-w-none">
  <div class="rise-in pt-4 pb-4">
    <div class="flex items-center justify-between gap-3">
      <h1 class="page-title min-w-0 truncate">{who ?? 'You'}</h1>
      {#if group.members.length > 1 && membersById.has(user.id)}
        <PillSelect
          bind:value={() => (subjectId === user.id ? ME : subjectId), (next) => (picked = next === ME ? null : { groupId: group.id, memberId: next })}
          options={memberOptions}
          label="Member"
        />
      {/if}
    </div>
    {#if goal && progress}
      <p class="dot-list mt-1 text-sm text-muted-foreground">
        <span>{goal.name}</span>
        <span class="tabular">
          {#if progress.phase === 'upcoming'}starts {formatDate(goal.startDate)}
          {:else if progress.phase === 'finished'}ended {formatDate(goal.endDate)}
          {:else}day {progress.dayNumber} of {progress.totalDays}{/if}
        </span>
      </p>
    {/if}
  </div>
  {#if !goal || !progress || !member || !log?.days.length}
    <EmptyState>
      {#if !goal}Your group has no current goal.
      {:else if !member}Join this group to see your share.
      {:else if !goal.components.length}This goal has no activities yet.
      {:else}Your progress will appear when the challenge starts.{/if}
    </EmptyState>
  {:else}
    <div class="grid items-start gap-3 lg:grid-cols-2 lg:gap-4">
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:sticky lg:gap-4" {@attach stickyColumn}>
        <ShareCard {group} {goal} userId={subjectId} viewerId={user.id} {who} {progress} {now} {month} />
        {#if group.members.length > 1}
          <GroupBreakdown {scores} {progress} {group} userId={subjectId} viewerId={user.id} />
        {/if}
      </div>
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:gap-4">
        {#key `${goal.id}:${subjectId}`}
          <GoalArc {goal} {log} {progress} {month} {who} />
        {/key}
        {#if progress.phase === 'finished'}
          <a href="/g/{group.id}" class="flex items-center justify-between rounded-card bg-card shadow-card p-4 text-sm font-medium transition-colors hover:bg-accent sm:px-5">
            See the challenge recap <ChevronRightIcon class="size-4 text-muted-foreground" />
          </a>
        {/if}
        {#if tally || group.achievementsEnabled || badge}
          <section class="flex flex-col gap-3" aria-label="Crowns and titles">
            <h2 class="px-1 pt-2 font-semibold tracking-tight">Crowns and titles</h2>
            <MemberHonors {member} {group} {goal} {tally} today={progress.today} {now} userId={user.id} class="rounded-card bg-card shadow-card p-4 sm:p-5 [&_li]:bg-secondary" />
          </section>
        {/if}
        <section class="flex flex-col gap-3" aria-label={activityHeading}>
          <h2 class="px-1 pt-2 font-semibold tracking-tight">{activityHeading}</h2>
          {#if entries.length}
            <FeedList {group} {goal} {entries} {now} {user} {onOpen} />
          {:else}
            <EmptyState>{who ? 'No activity yet.' : 'No activity yet. Tap + to log your first tally.'}</EmptyState>
          {/if}
        </section>
      </div>
    </div>
  {/if}
</div>
