<script lang="ts">
  import type { CommissionerPin, Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import FeedList from '$lib/components/FeedList.svelte'
  import PillTabs from '$lib/components/PillTabs.svelte'
  import PinnedComment from '$lib/components/PinnedComment.svelte'

  let { group, goal, now, user, canLog, onOpen, onOpenPin }: {
    group: GroupDetail
    goal: GoalDetail | null
    now: Date
    user: User
    canLog: boolean
    onOpen: (entry: Entry, focusComposer: boolean) => void
    onOpenPin: (pin: CommissionerPin) => void
  } = $props()

  let scope = $state<'everyone' | 'mine'>('everyone')
  const entries = $derived(goal?.entries.filter((e) => scope === 'everyone' || e.userId === user.id) ?? [])
</script>

<div class="mx-auto flex max-w-xl flex-col gap-3">
  <div class="rise-in flex items-end justify-between gap-3 pt-4 pb-2">
    <div class="min-w-0">
      <h1 class="page-title">Feed</h1>
      {#if goal}<p class="mt-0.5 truncate text-sm text-muted-foreground">{goal.name}</p>{/if}
    </div>
    {#if goal}
      <PillTabs bind:value={scope} label="Feed filter" options={[{ value: 'everyone', label: 'Everyone' }, { value: 'mine', label: 'Mine' }]} />
    {/if}
  </div>

  <PinnedComment {group} {now} {user} onOpen={onOpenPin} />

  {#if !goal}
    <p class="rounded-card bg-card shadow-card px-5 py-8 text-center text-sm text-muted-foreground">There is no goal yet, so there is nothing in the feed.</p>
  {:else if entries.length === 0}
    <p class="rounded-card bg-card shadow-card px-5 py-8 text-center text-sm text-muted-foreground">
      {canLog && !goal.archived ? 'Nothing logged yet. Tap + to add the first tally.' : 'Nothing was logged.'}
    </p>
  {:else}
    <FeedList {group} {goal} {entries} {now} {user} {onOpen} />
  {/if}
</div>
