<script lang="ts">
  import { toast } from 'svelte-sonner'
  import { titleName } from '$shared/achievements'
  import { createInfiniteQuery, createQuery, useQueryClient } from '@tanstack/svelte-query'
  import type { CommissionerPin, Entry, User } from '$shared/api'
  import { todayIn } from '$shared/dates'
  import EntryDrawer from '$lib/components/EntryDrawer.svelte'
  import EntryThreadDrawer from '$lib/components/EntryThreadDrawer.svelte'
  import MembersDrawer from '$lib/components/MembersDrawer.svelte'
  import AppHeader from '$lib/components/AppHeader.svelte'
  import AppShell from '$lib/components/AppShell.svelte'
  import BottomNav from '$lib/components/BottomNav.svelte'
  import CommissionerBanner from '$lib/components/CommissionerBanner.svelte'
  import { isNotFound } from '$lib/api'
  import { commissionerSignature } from '$lib/commissioner'
  import { refreshEffects } from '$lib/commissioner-effects'
  import LoadError from '$lib/components/LoadError.svelte'
  import PageSkeleton from '$lib/components/PageSkeleton.svelte'
  import { connectLive } from '$lib/live.svelte'
  import { rememberLastGroup } from '$lib/last-group'
  import { swipeNavigation } from '$lib/swipe'
  import { entryQuery, feedQuery, goalQuery, groupQuery, loadedEntry } from '$lib/queries'
  import { GROUP_TABS, type GroupTab, groupTabHref } from '$shared/routes'
  import { navigate, router } from '$lib/router.svelte'
  import Admin from './Admin.svelte'
  import Dashboard from './Dashboard.svelte'
  import Feed from './Feed.svelte'
  import History from './History.svelte'
  import Leaderboard from './Leaderboard.svelte'
  import You from './You.svelte'
  import NotFound from './NotFound.svelte'

  const CLOCK_TICK_MS = 60_000

  let { groupId, tab, user }: { groupId: string; tab: GroupTab; user: User } = $props()

  const queryClient = useQueryClient()

  // Always refetched on opening or coming back to the app, so a new banner shows up even over fresh cached data.
  const group = createQuery(() => ({ ...groupQuery(groupId), refetchOnMount: 'always' as const, refetchOnWindowFocus: 'always' as const }))
  const currentGoalId = $derived(group.data?.goals.find((g) => !g.archived)?.id)
  const viewedGoalId = $derived(tab === 'you' ? currentGoalId : router.url.searchParams.get('goal') ?? currentGoalId)
  const currentGoal = createQuery(() => ({ ...goalQuery(currentGoalId ?? ''), enabled: !!currentGoalId }))
  const viewedGoal = createQuery(() => ({ ...goalQuery(viewedGoalId ?? ''), enabled: !!viewedGoalId }))
  // Loads alongside the goal, so the activity on these tabs does not wait for it.
  const feed = createInfiniteQuery(() => ({ ...feedQuery(viewedGoalId ?? ''), enabled: !!viewedGoalId && (tab === 'dashboard' || tab === 'feed') }))
  const tabGoal = $derived(tab === 'admin' ? currentGoal : tab === 'history' ? null : viewedGoal)
  const tabGoalId = $derived(tab === 'admin' ? currentGoalId : tab === 'history' ? undefined : viewedGoalId)

  let now = $state(new Date())
  $effect(() => {
    const timer = setInterval(() => (now = new Date()), CLOCK_TICK_MS)
    return () => clearInterval(timer)
  })

  $effect(() => {
    if (group.data) rememberLastGroup(group.data.id)
  })

  // Waits for the group to load, so nobody outside it tries to connect.
  const isMember = $derived(!!group.data)
  $effect(() => {
    if (isMember) return connectLive(groupId)
  })

  const today = $derived(group.data ? todayIn(group.data.timezone, now) : '')
  const canLog = $derived(!!currentGoal.data && today >= currentGoal.data.startDate)

  let drawerOpen = $state(false)
  let editingEntry = $state<Entry | null>(null)
  let threadOpen = $state(false)
  let threadOf = $state<{ goalId: string; entryId: string } | null>(null)
  let threadFocus = $state(false)
  let threadJump = $state<string | null>(null)
  let membersOpen = $state(false)

  const thread = createQuery(() => ({ ...entryQuery(threadOf?.goalId ?? '', threadOf?.entryId ?? ''), enabled: threadOpen && !!threadOf }))
  const threadEntry = $derived(threadOf?.goalId === viewedGoalId && !isNotFound(thread.error) ? (thread.data ?? null) : null)

  $effect(() => {
    if (!threadOpen || !isNotFound(thread.error)) return
    threadOpen = false
    toast('That log was deleted')
  })

  function openLog(entry: Entry | null = null) {
    editingEntry = entry
    drawerOpen = true
  }

  function openThread(entry: Entry, focusComposer: boolean, jumpToCommentId: string | null = null) {
    if (!viewedGoalId) return
    const { queryKey } = entryQuery(viewedGoalId, entry.id)
    // Shows the feed's copy straight away, already due for a refresh.
    if (queryClient.getQueryData(queryKey) !== entry) queryClient.setQueryData(queryKey, entry, { updatedAt: 0 })
    threadOf = { goalId: viewedGoalId, entryId: entry.id }
    threadFocus = focusComposer
    threadJump = jumpToCommentId
    threadOpen = true
  }

  function openPin(pin: CommissionerPin) {
    const entry = pin.goalId === viewedGoalId ? loadedEntry(pin.goalId, pin.entryId) : undefined
    if (entry) return openThread(entry, false, pin.commentId)
    // Pinned on another goal, or not loaded here yet: go through the entry link, which refetches first.
    const params = new URLSearchParams({ goal: pin.goalId, entry: pin.entryId, comment: pin.commentId })
    navigate(`${router.url.pathname}?${params}`)
  }

  // The Commissioner hands out badges and pins while it replies, so a change in its replies means the
  // group may have changed too, whether the reply arrived by polling, a refetch or a deletion.
  let repliesSeen: { from: string; signature: string } | undefined
  $effect(() => {
    if (!viewedGoalId) return
    const pages = feed.data?.pages ?? []
    const signature = commissionerSignature([...pages.flatMap((page) => page.entries), ...(threadEntry ? [threadEntry] : [])])
    // Scrolling to older logs or opening a thread brings in replies that are not news.
    const from = [viewedGoalId, pages.length, threadEntry?.id].join()
    if (repliesSeen?.from === from && repliesSeen.signature !== signature) refreshEffects(queryClient, groupId)
    repliesSeen = { from, signature }
  })

  function editFromThread(entry: Entry) {
    threadOpen = false
    openLog(entry)
  }

  $effect(() => {
    const linkedEntryId = router.url.searchParams.get('entry')
    if (!linkedEntryId || !viewedGoalId) return
    const linked = queryClient.fetchQuery({ ...entryQuery(viewedGoalId, linkedEntryId), staleTime: 0 })
    linked.catch((error) => (isNotFound(error) ? null : undefined)).then((entry) => {
      if (entry === undefined) return
      const linkedCommentId = router.url.searchParams.get('comment')
      if (entry) openThread(entry, false, linkedCommentId)
      else if (linkedCommentId) {
        toast.error('That comment is no longer there')
        refreshEffects(queryClient, groupId)
      }
      const url = new URL(router.url)
      url.searchParams.delete('entry')
      url.searchParams.delete('comment')
      navigate(url.pathname + url.search, { replace: true })
    })
  })

  // Baseline the first response without celebrating historical/backfilled awards.
  let titleBaseline: Set<string> | undefined
  let awardsGroup = ''
  $effect(() => {
    const data = group.data
    if (!data) return
    if (awardsGroup !== data.id) { awardsGroup = data.id; titleBaseline = undefined }
    const earned = data.achievementsEnabled ? data.earnedTitles?.filter((t) => t.userId === user.id) ?? [] : []
    if (titleBaseline) {
      for (const title of earned.filter((t) => !titleBaseline!.has(t.titleId))) {
        toast.success(`You're now ${titleName(title.titleId)}.`)
      }
    }
    titleBaseline = new Set(earned.map((t) => t.titleId))
  })

  const navItems = $derived(
    GROUP_TABS.filter((t) => t.inNav).map((t) => ({
      id: t.id,
      label: t.navLabel,
      href: groupTabHref(groupId, t),
    })),
  )
  const neighborTab = (direction: 1 | -1) => {
    const index = navItems.findIndex((item) => item.id === tab)
    return index < 0 ? undefined : navItems[index + direction]
  }
  const swipeTabs = swipeNavigation({
    canSwipe: (direction) => !!neighborTab(direction),
    onSwipe: (direction) => {
      const next = neighborTab(direction)
      if (next) navigate(next.href)
    },
  })
  const pageTitle = $derived(GROUP_TABS.find((t) => t.id === tab)!.title)
</script>

<svelte:head>
  <title>{group.data ? `${pageTitle} · ${group.data.name} · Tally Up` : 'Tally Up'}</title>
</svelte:head>

{#if group.isError && isNotFound(group.error)}
  <NotFound />
{:else if group.isError && !group.data}
  <main class="mx-auto max-w-xl px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
    <LoadError message="Could not load this group." onRetry={() => group.refetch()} />
  </main>
{:else}
  <AppShell>
  <AppHeader {user} currentGroup={group.data ?? null} />

  <!-- Clip sideways so a page dragged by a swipe never widens the viewport. -->
  <div class="overflow-x-clip">
    <main class="mx-auto max-w-6xl [touch-action:pan-y_pinch-zoom] px-4 pt-2 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6" {@attach swipeTabs}>
      {#if group.data}<CommissionerBanner group={group.data} class="mx-auto mb-3 max-w-xl" />{/if}
      {#if !group.data || (tabGoalId && tabGoal?.isPending)}
        <PageSkeleton {tab} />
      {:else if tabGoal?.isError && !tabGoal.data}
        <LoadError message="Could not load this goal." onRetry={() => tabGoal.refetch()} />
      {:else if tab === 'dashboard'}
        <Dashboard
          group={group.data}
          goal={viewedGoal.data ?? null}
          {now}
          {user}
          {canLog}
          onOpen={openThread}
          onOpenPin={openPin}
          onShowMembers={() => (membersOpen = true)}
        />
      {:else if tab === 'feed'}
        <Feed group={group.data} goal={viewedGoal.data ?? null} {now} {user} {canLog} onOpen={openThread} onOpenPin={openPin} />
      {:else if tab === 'leaderboard'}
        <Leaderboard group={group.data} goal={viewedGoal.data ?? null} {today} {now} {user} />
      {:else if tab === 'you'}
        <You group={group.data} goal={currentGoal.data ?? null} {now} {user} onOpen={openThread} />
      {:else if tab === 'history'}
        <History group={group.data} />
      {:else if tab === 'admin' && group.data.isAdmin}
        <Admin group={group.data} goal={currentGoal.data ?? null} {today} {now} {user} />
      {:else}
        <NotFound />
      {/if}
    </main>
  </div>

  {#snippet overlay()}
    <BottomNav items={navItems} active={tab} {canLog} onLog={() => openLog()} />
  {/snippet}
  </AppShell>

  {#if group.data && currentGoal.data}
    <EntryDrawer bind:open={drawerOpen} group={group.data} goal={currentGoal.data} {today} {now} entry={editingEntry} userId={user.id} />
  {/if}
  {#if group.data && viewedGoal.data}
    <EntryThreadDrawer
      bind:open={threadOpen}
      entry={threadEntry}
      goal={viewedGoal.data}
      group={group.data}
      {user}
      {now}
      focusComposer={threadFocus}
      jumpToCommentId={threadJump}
      onEdit={editFromThread}
    />
  {/if}
  {#if group.data}
    <MembersDrawer bind:open={membersOpen} group={group.data} goal={viewedGoal.data ?? null} {today} {now} {user} />
  {/if}
{/if}
