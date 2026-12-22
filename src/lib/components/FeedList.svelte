<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query'
  import { tick } from 'svelte'
  import type { Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import { groupBy } from '$shared/collections'
  import { todayIn } from '$shared/dates'
  import ActivityItem from '$lib/components/ActivityItem.svelte'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import FeedSkeleton from '$lib/components/FeedSkeleton.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import { Button } from '$lib/components/ui/button'
  import { formatDayLabel } from '$lib/format'
  import { entryImpact } from '$lib/impact'
  import { pageScroller } from '$lib/page-scroll'
  import { inWindow } from '$lib/progress'
  import { feedQuery, rewindFeed } from '$lib/queries'

  const PRELOAD_MARGIN = '600px'

  let { group, goal, memberId = null, onlyCounted = false, empty, now, user, onOpen }: {
    group: GroupDetail
    goal: GoalDetail
    /** Shows one member's logs instead of everyone's. */
    memberId?: string | null
    /** Leaves out logs outside the goal's dates. */
    onlyCounted?: boolean
    /** What to say when there are no logs. */
    empty: string
    now: Date
    user: User
    onOpen: (entry: Entry, focusComposer: boolean) => void
  } = $props()

  const feed = createInfiniteQuery(() => feedQuery(goal.id, memberId))
  let sentinel = $state<HTMLElement>()

  const componentsById = $derived(new Map(goal.components.map((c) => [c.id, c])))
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  // Keyed by id, because a log whose date was edited between two page loads can turn up on both.
  const entries = $derived([...new Map((feed.data?.pages ?? []).flatMap((page) => page.entries).map((e) => [e.id, e])).values()])
  const days = $derived([...groupBy(onlyCounted ? entries.filter((e) => inWindow(goal, e)) : entries, (e) => e.date)])
  const today = $derived(todayIn(group.timezone, now))

  $effect(() => {
    const left = [goal.id, memberId] as const
    return () => rewindFeed(...left)
  })

  // A log that arrives above the screen must not push away what someone is reading. Not every browser takes care of that.
  $effect.pre(() => {
    void entries
    const scroller = pageScroller()
    if (!scroller) return
    const top = scroller.getBoundingClientRect().top
    const rows = [...scroller.querySelectorAll('[data-feed-entry]')]
    const anchor = rows.find((row) => row.getBoundingClientRect().bottom > top)
    const before = anchor?.getBoundingClientRect().top ?? 0
    // Someone at the start of the feed wants to see what is new.
    if (!anchor || (anchor === rows[0] && before >= top)) return
    tick().then(() => {
      if (anchor.isConnected) scroller.scrollTop += anchor.getBoundingClientRect().top - before
    })
  })

  // Re-observe after each page so a sentinel that is still on screen loads the next page too.
  $effect(() => {
    void entries.length
    if (!sentinel || feed.isFetchingNextPage) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && feed.fetchNextPage(), { root: pageScroller(), rootMargin: PRELOAD_MARGIN })
    observer.observe(sentinel)
    return () => observer.disconnect()
  })
</script>

{#each days as [date, dayEntries], i (date)}
  <section class="rise-in" style="animation-delay: {Math.min(i, 4) * 40}ms" aria-label={formatDayLabel(date, today)}>
    <h3 class="mb-2 px-1 text-xs font-medium text-muted-foreground">{formatDayLabel(date, today)}</h3>
    <ul class="flex flex-col divide-y rounded-card bg-card shadow-card px-4">
      {#each dayEntries as entry (entry.id)}
        <li class="py-3.5" data-feed-entry>
          <ActivityItem
            {entry}
            {group}
            {componentsById}
            goalId={goal.id}
            userId={user.id}
            {membersById}
            {now}
            impact={entryImpact(goal, entry)}
            largestImpact={goal.marks.largest}
            showComments
            compact
            timeZone={group.timezone}
            onOpen={(focus) => onOpen(entry, focus)}
          />
        </li>
      {/each}
    </ul>
  </section>
{/each}
{#if feed.isPending}
  <div class="appear [animation-delay:120ms]" aria-busy="true" aria-label="Loading activity"><FeedSkeleton rows={4} /></div>
{:else if feed.isError && !feed.data}
  <LoadError message="Could not load the activity." onRetry={() => feed.refetch()} />
{:else if feed.isFetchNextPageError}
  <div class="py-2 text-center"><Button variant="secondary" size="sm" onclick={() => feed.fetchNextPage()}>Load more</Button></div>
{:else if feed.hasNextPage}
  <div bind:this={sentinel} class="py-4 text-center text-xs text-muted-foreground" aria-hidden="true">Loading more…</div>
{:else if !days.length}
  <EmptyState>{empty}</EmptyState>
{/if}
