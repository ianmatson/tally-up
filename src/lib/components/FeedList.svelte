<script lang="ts">
  import type { Entry, GoalDetail, GroupDetail, User } from '$shared/api'
  import { todayIn } from '$shared/dates'
  import ActivityItem from '$lib/components/ActivityItem.svelte'
  import { formatDayLabel } from '$lib/format'
  import { entryImpacts } from '$lib/impact'
  import { pageScroller } from '$lib/page-scroll'

  const PAGE_SIZE = 20
  const PRELOAD_MARGIN = '600px'

  let { group, goal, entries, now, user, onOpen }: {
    group: GroupDetail
    goal: GoalDetail
    entries: Entry[]
    now: Date
    user: User
    onOpen: (entry: Entry, focusComposer: boolean) => void
  } = $props()

  let limit = $state(PAGE_SIZE)
  let sentinel = $state<HTMLElement>()

  const componentsById = $derived(new Map(goal.components.map((c) => [c.id, c])))
  const impact = $derived(entryImpacts(goal))
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const sorted = $derived(entries.toSorted((a, b) => b.date.localeCompare(a.date) || b.occurredAt - a.occurredAt))
  const today = $derived(todayIn(group.timezone, now))
  const days = $derived.by(() => {
    const byDay = new Map<string, Entry[]>()
    for (const entry of sorted.slice(0, limit)) byDay.set(entry.date, [...(byDay.get(entry.date) ?? []), entry])
    return [...byDay]
  })
  const hasMore = $derived(sorted.length > limit)

  // Re-observe after each page so a sentinel that is still on screen loads the next page too.
  $effect(() => {
    void limit
    if (!sentinel || !hasMore) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) limit += PAGE_SIZE
      },
      { root: pageScroller(), rootMargin: PRELOAD_MARGIN },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  })
</script>

{#each days as [date, dayEntries], i (date)}
  <section class="rise-in" style="animation-delay: {Math.min(i, 4) * 40}ms" aria-label={formatDayLabel(date, today)}>
    <h3 class="mb-2 px-1 text-xs font-medium text-muted-foreground">{formatDayLabel(date, today)}</h3>
    <ul class="flex flex-col divide-y rounded-card bg-card shadow-card px-4">
      {#each dayEntries as entry (entry.id)}
        <li class="py-3.5">
          <ActivityItem
            {entry}
            {group}
            {componentsById}
            goalId={goal.id}
            userId={user.id}
            {membersById}
            {now}
            impact={impact.impacts.get(entry.id)}
            largestImpact={impact.largest}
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
{#if hasMore}
  <div bind:this={sentinel} class="py-4 text-center text-xs text-muted-foreground" aria-hidden="true">Loading more…</div>
{/if}
