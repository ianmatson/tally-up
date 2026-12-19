<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { memberLabel } from '$lib/format'
  import { lastLogDates } from '$lib/standings'
  import { cn } from '$lib/utils'
  import UserAvatar from './UserAvatar.svelte'

  /** Faces shown before the rest fold into a count. */
  const SHOWN = 6
  /** More people than this are counted instead of named. */
  const NAMED = 2

  let { group, goal, today, userId, onOpen, class: className }: {
    group: GroupDetail
    goal: GoalDetail
    today: string
    userId: string
    onOpen: () => void
    class?: string
  } = $props()

  const list = new Intl.ListFormat(undefined, { type: 'conjunction' })
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const lastLogs = $derived(lastLogDates(goal, today))
  const roster = $derived(
    group.members
      .map((member) => ({ member, logged: lastLogs.get(member.id) === today }))
      // Stable, so each half keeps the order people joined in. The viewer leads their half.
      .sort((a, b) => Number(b.logged) - Number(a.logged) || Number(b.member.id === userId) - Number(a.member.id === userId)),
  )
  const logged = $derived(roster.filter((r) => r.logged).length)
  const waiting = $derived(roster.filter((r) => !r.logged))
  const shown = $derived(roster.slice(0, roster.length > SHOWN ? SHOWN - 1 : SHOWN))

  const note = $derived.by(() => {
    if (!waiting.length) return 'Everyone is on the board'
    if (waiting.some((r) => r.member.id === userId)) return logged ? 'Your turn. Tap + to log.' : 'Be the first. Tap + to log.'
    if (waiting.length > NAMED) return `Waiting on ${waiting.length} members`
    return `Waiting on ${list.format(waiting.map((r) => memberLabel(membersById, r.member.id, userId)))}`
  })
</script>

<button
  type="button"
  class={cn('rise-in flex w-full items-center gap-3 rounded-2xl bg-card py-2.5 pr-3 pl-4 text-left transition-colors hover:bg-accent', className)}
  aria-label="{logged} of {roster.length} members logged today. {note}. Show members."
  onclick={onOpen}
>
  <span class="min-w-0 flex-1">
    <span class="block text-sm font-medium"><span class="tabular">{logged} of {roster.length}</span> logged today</span>
    <span class="block truncate text-xs text-muted-foreground">{note}</span>
  </span>
  <span class="flex shrink-0 items-center gap-1" aria-hidden="true">
    {#each shown as { member, logged: done } (member.id)}
      <span class={cn('relative rounded-full', !done && 'opacity-40')}>
        <UserAvatar name={member.name} avatarUrl={member.avatarUrl} size="sm" tone={member.id === userId ? 'highlight' : 'muted'} />
        {#if done}
          <span class="absolute -right-0.5 -bottom-0.5 grid size-3 place-items-center rounded-full bg-foreground text-background ring-[1.5px] ring-card">
            <CheckIcon class="size-2" strokeWidth={4} />
          </span>
        {/if}
      </span>
    {/each}
    {#if roster.length > shown.length}
      <span class="tabular relative grid h-6 min-w-6 place-items-center rounded-full bg-secondary px-1.5 text-[0.65rem] font-semibold text-muted-foreground">
        +{roster.length - shown.length}
      </span>
    {/if}
  </span>
</button>
