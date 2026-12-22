<script lang="ts">
  import type { GoalDetail, GroupDetail, User } from '$shared/api'
  import CheckIcon from '@lucide/svelte/icons/check'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import { createMutation, useQueryClient } from '@tanstack/svelte-query'
  import { toast } from 'svelte-sonner'
  import { api } from '$lib/api'
  import { badgeFor } from '$lib/commissioner'
  import { crownTallies } from '$lib/crowns'
  import { groupQuery, groupsQuery } from '$lib/queries'
  import { navigate } from '$lib/router.svelte'
  import ConfirmDialog from './ConfirmDialog.svelte'
  import CommissionerBadgeChip from './CommissionerBadgeChip.svelte'
  import MemberHonors from './MemberHonors.svelte'
  import { expand } from '$lib/motion'
  import { cn } from '$lib/utils'
  import { titleName } from '$shared/achievements'
  import { formatDayLabel, formatMembers } from '$lib/format'
  import { lastLogDates } from '$lib/standings'
  import { Button } from '$lib/components/ui/button'
  import * as Drawer from '$lib/components/ui/drawer'
  import DrawerCloseButton from './DrawerCloseButton.svelte'
  import UserAvatar from './UserAvatar.svelte'

  let { open = $bindable(false), group, user, goal, today, now }: { open: boolean; group: GroupDetail; user: User; goal: GoalDetail | null; today: string; now: Date } = $props()

  let expanded = $state<string | null>(null)
  let confirmLeave = $state(false)
  const queryClient = useQueryClient()
  const lastMember = $derived(group.members.length === 1)
  const leave = createMutation(() => ({
    mutationFn: () => api(`/groups/${group.id}/membership`, { method: 'DELETE' }),
    onSuccess: async () => {
      open = false
      queryClient.removeQueries({ queryKey: groupQuery(group.id).queryKey })
      await queryClient.invalidateQueries({ queryKey: groupsQuery().queryKey })
      toast.success(lastMember ? 'Group deleted' : `You left ${group.name}`)
      navigate('/')
    },
  }))
  $effect(() => { if (open) expanded = user.id })

  const crowns = $derived(goal ? crownTallies(goal, today) : new Map())
  const hasHonors = $derived(!!goal || !!group.achievementsEnabled)
  // Only while the goal is running: on a past goal "last logged" is history, not a nudge.
  const running = $derived(!!goal && !goal.archived && today >= goal.startDate && today <= goal.endDate)
  const lastLogs = $derived(goal && running ? lastLogDates(goal, today) : new Map<string, string>())
  function logStatus(memberId: string): string | null {
    if (!running) return null
    const last = lastLogs.get(memberId)
    if (!last) return 'No logs yet'
    return last === today ? 'Logged today' : `Last logged ${formatDayLabel(last, today).replace('Yesterday', 'yesterday')}`
  }
  const joined = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
</script>

<Drawer.Root bind:open>
  <Drawer.Content>
    <div class="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col">
      <Drawer.Header class="relative px-4 pt-3 pb-3 text-left">
        <Drawer.Title class="pr-10 text-xl font-semibold tracking-tight">Members</Drawer.Title>
        <Drawer.Description>{group.name} · {formatMembers(group.members.length)}</Drawer.Description>
        <DrawerCloseButton />
      </Drawer.Header>
      <ul class="scroll-fade-b scroll-fade-b-6 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-6">
        {#each group.members as member (member.id)}
          {@const badge = badgeFor(group, member.id, now)}
          {@const canExpand = hasHonors || !!badge}
          {@const isOpen = canExpand && expanded === member.id}
          <li>
            <button
              type="button"
              class="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors enabled:hover:bg-accent"
              aria-expanded={canExpand ? isOpen : undefined}
              disabled={!canExpand}
              onclick={() => (expanded = isOpen ? null : member.id)}
            >
              <span class="relative shrink-0">
                <UserAvatar name={member.name} avatarUrl={member.avatarUrl} size="lg" tone={member.id === user.id ? 'highlight' : 'muted'} />
                {#if lastLogs.get(member.id) === today}
                  <span class="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-foreground text-background ring-2 ring-popover" aria-hidden="true">
                    <CheckIcon class="size-2.5" strokeWidth={4} />
                  </span>
                {/if}
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="truncate font-medium">{member.name}{member.id === user.id ? ' (you)' : ''}</span>
                  {#if badge}<CommissionerBadgeChip {badge} static class="max-w-[40%] shrink" />{/if}
                </div>
                <div class="truncate text-xs text-muted-foreground">
                  {[group.achievementsEnabled && titleName(member.selectedTitle), logStatus(member.id) ?? `Joined ${joined.format(member.joinedAt)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              {#if canExpand}
                <ChevronDownIcon class={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-180')} />
              {/if}
            </button>
            {#if isOpen}<div class="pt-1 pb-2" transition:expand><MemberHonors {member} {group} {goal} tally={crowns.get(member.id)} {today} {now} userId={user.id} /></div>{/if}
          </li>
        {/each}
      </ul>
      <Drawer.Footer class="pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {#if group.isAdmin}
          <Button href="/g/{group.id}/admin" variant="secondary" size="lg" class="h-12" onclick={() => (open = false)}>Invite or manage members</Button>
        {/if}
        <Button variant="ghost" class="text-muted-foreground hover:text-destructive" disabled={leave.isPending} onclick={() => (confirmLeave = true)}>
          Leave group
        </Button>
      </Drawer.Footer>
    </div>
  </Drawer.Content>
</Drawer.Root>

<ConfirmDialog
  bind:open={confirmLeave}
  title={lastMember ? `Delete ${group.name}?` : `Leave ${group.name}?`}
  description={lastMember
    ? 'You are the only member, so leaving deletes the group and all of its goals.'
    : 'This deletes everything you logged, commented and reacted in this group. If everyone else has left, the group is deleted too.'}
  confirmLabel={lastMember ? 'Delete group' : 'Leave group'}
  onConfirm={() => leave.mutate()}
/>
