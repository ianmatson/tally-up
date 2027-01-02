<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check'
  import CopyIcon from '@lucide/svelte/icons/copy'
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis'
  import MegaphoneIcon from '@lucide/svelte/icons/megaphone'
  import PinIcon from '@lucide/svelte/icons/pin'
  import ShieldIcon from '@lucide/svelte/icons/shield'
  import UserMinusIcon from '@lucide/svelte/icons/user-minus'
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw'
  import Share2Icon from '@lucide/svelte/icons/share-2'
  import { createMutation, useQueryClient } from '@tanstack/svelte-query'
  import { untrack } from 'svelte'
  import { toast } from 'svelte-sonner'
  import type { GoalDetail, GoalInput, GroupDetail, Member, User } from '$shared/api'
  import defaultSheet from '$shared/commissioner-personality.md?raw'
  import { parseGoalTemplate } from '$shared/goal-template'
  import { LIMITS } from '$shared/limits'
  import { api } from '$lib/api'
  import { COMMISSIONER_NAME, activeBadges, activePin, formatExpiry, groupBanner } from '$lib/commissioner'
  import { forgetEffects, refreshEffects, removeEffects } from '$lib/commissioner-effects'
  import AdminShield from '$lib/components/AdminShield.svelte'
  import CommissionerBadgeChip from '$lib/components/CommissionerBadgeChip.svelte'
  import ConfirmDialog from '$lib/components/ConfirmDialog.svelte'
  import GoalForm from '$lib/components/GoalForm.svelte'
  import UserAvatar from '$lib/components/UserAvatar.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import * as Card from '$lib/components/ui/card'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Switch } from '$lib/components/ui/switch'
  import { Textarea } from '$lib/components/ui/textarea'
  import { formatMembers } from '$lib/format'
  import { allGoalsKey, goalQuery, groupQuery, groupsQuery } from '$lib/queries'
  import { navigate, router } from '$lib/router.svelte'
  import { cn } from '$lib/utils'

  let { group, goal, today, now, user }: { group: GroupDetail; goal: GoalDetail | null; today: string; now: Date; user: User } = $props()

  const queryClient = useQueryClient()
  const inviteUrl = $derived(`${window.location.origin}/join/${group.inviteCode}`)
  const canShare = typeof navigator.share === 'function'
  const goalDefinition = $derived(
    goal ? JSON.stringify([goal.id, goal.name, goal.startDate, goal.endDate, goal.components]) : '',
  )

  /** From a link to a ready-made goal, by way of NewGoal. */
  const template = $derived(parseGoalTemplate(router.url.searchParams))
  let goalMode = $state<'edit' | 'new'>(untrack(() => (template ? 'new' : 'edit')))
  let groupName = $state(untrack(() => group.name))
  let memberToRemove = $state<Member | null>(null)
  let confirmResetInvite = $state(false)
  let confirmClearMemory = $state(false)
  let confirmClearEffects = $state(false)
  let confirmResetPersonality = $state(false)

  const DEFAULT_PERSONALITY = defaultSheet.trim()
  const savedPersonality = $derived(group.commissionerPersonality ?? DEFAULT_PERSONALITY)
  let personality = $state(untrack(() => savedPersonality))

  const refreshGroup = () => queryClient.invalidateQueries({ queryKey: groupQuery(group.id).queryKey })

  const saveGoal = createMutation(() => ({
    mutationFn: (input: GoalInput) => api(`/goals/${goal!.id}`, { method: 'PUT', body: input }),
    onSuccess: async () => {
      refreshGroup()
      await queryClient.invalidateQueries({ queryKey: goalQuery(goal!.id).queryKey })
      toast.success('Goal saved')
    },
  }))

  const createGoal = createMutation(() => ({
    mutationFn: (input: GoalInput) => api(`/groups/${group.id}/goals`, { method: 'POST', body: input }),
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: allGoalsKey })
      await refreshGroup()
      goalMode = 'edit'
      toast.success('Goal created')
      navigate(`/g/${group.id}`)
    },
  }))

  const renameGroup = createMutation(() => ({
    mutationFn: (name: string) => api(`/groups/${group.id}`, { method: 'PATCH', body: { name } }),
    onSuccess: () => {
      refreshGroup()
      queryClient.invalidateQueries({ queryKey: groupsQuery().queryKey })
      toast.success('Group renamed')
    },
  }))

  const resetInvite = createMutation(() => ({
    mutationFn: () => api(`/groups/${group.id}/invite-code`, { method: 'POST' }),
    onSuccess: async () => {
      await refreshGroup()
      showFeedback('renewed')
    },
  }))

  const setRole = createMutation(() => ({
    mutationFn: ({ memberId, role }: { memberId: string; role: 'member' | 'admin' }) =>
      api(`/groups/${group.id}/members/${memberId}/role`, { method: 'PUT', body: { role } }),
    onSuccess: (_, { role }) => {
      refreshGroup()
      toast.success(role === 'admin' ? 'Admin added' : 'Admin removed')
    },
  }))

  const removeMember = createMutation(() => ({
    mutationFn: (memberId: string) => api(`/groups/${group.id}/members/${memberId}`, { method: 'DELETE' }),
    onSuccess: () => {
      refreshGroup()
      queryClient.invalidateQueries({ queryKey: allGoalsKey })
      toast.success('Member removed')
    },
  }))

  const setCommissioner = createMutation(() => ({
    mutationFn: (enabled: boolean) => api(`/groups/${group.id}/commissioner`, { method: 'PUT', body: { enabled } }),
    onMutate: (enabled) => {
      const { queryKey } = groupQuery(group.id)
      queryClient.setQueryData(queryKey, (data) => data && { ...data, commissionerEnabled: enabled })
      return { queryKey }
    },
    onError: (_error, enabled, context) => {
      if (context) queryClient.setQueryData(context.queryKey, (data) => data && { ...data, commissionerEnabled: !enabled })
    },
    onSuccess: (_, enabled) => {
      // Turning it off takes back every badge, pin and reaction it gave.
      if (!enabled) forgetEffects(queryClient, group.id)
      toast.success(enabled ? 'Commissioner turned on' : 'Commissioner turned off')
    },
    onSettled: () => refreshEffects(queryClient, group.id, true),
  }))

  let confirmStreaksOff = $state(false)
  const setStreaks = createMutation(() => ({
    mutationFn: (enabled: boolean) => api(`/groups/${group.id}/streaks`, { method: 'PUT', body: { enabled } }),
    onSuccess: async (_, enabled) => {
      queryClient.invalidateQueries({ queryKey: allGoalsKey })
      await refreshGroup()
      toast.success(enabled ? 'Streaks turned on' : 'Streaks turned off')
    },
  }))

  const badges = $derived(activeBadges(group, now))
  const pin = $derived(activePin(group, now))
  const banner = $derived(groupBanner(group))
  const memberName = (id: string | null) =>
    id === null ? COMMISSIONER_NAME : (group.members.find((m) => m.id === id)?.name ?? 'Former member')

  const removeEffect = createMutation(() => removeEffects(queryClient, group.id))
  const clearEffects = createMutation(() => ({
    ...removeEffects(queryClient, group.id),
    onSuccess: () => {
      forgetEffects(queryClient, group.id)
      toast.success('Badges, pin, banner and reactions removed')
    },
  }))

  const savePersonality = createMutation(() => ({
    mutationFn: (sheet: string | null) =>
      api(`/groups/${group.id}/commissioner/personality`, { method: 'PUT', body: { personality: sheet } }),
    onSuccess: (_, sheet) => {
      const custom = sheet && sheet !== DEFAULT_PERSONALITY ? sheet : null
      queryClient.setQueryData(groupQuery(group.id).queryKey, (data) => data && { ...data, commissionerPersonality: custom })
      personality = custom ?? DEFAULT_PERSONALITY
      toast.success(custom ? 'Personality saved' : 'Personality reset to default')
    },
  }))

  // Nothing saved to lose: just put the default back in the box.
  function resetPersonality() {
    if (group.commissionerPersonality) confirmResetPersonality = true
    else personality = DEFAULT_PERSONALITY
  }

  const clearMemory = createMutation(() => ({
    mutationFn: () => api(`/groups/${group.id}/commissioner/memory`, { method: 'DELETE' }),
    onSuccess: () => toast.success('Commissioner memory cleared'),
  }))

  const FEEDBACK_MS = 2000
  let inviteFeedback = $state<'copied' | 'renewed' | null>(null)
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined

  function showFeedback(kind: 'copied' | 'renewed') {
    inviteFeedback = kind
    clearTimeout(feedbackTimer)
    feedbackTimer = setTimeout(() => (inviteFeedback = null), FEEDBACK_MS)
  }

  async function copyInvite() {
    await navigator.clipboard.writeText(inviteUrl)
    showFeedback('copied')
  }

  function shareInvite() {
    navigator.share({ title: `Join ${group.name}`, text: `Join ${group.name} on Tally Up`, url: inviteUrl }).catch(() => {})
  }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-3">
  <div class="rise-in pt-4 pb-2">
    <h1 class="page-title">Admin</h1>
    <p class="mt-0.5 text-sm text-muted-foreground">{group.name}</p>
  </div>

  <Card.Root>
    <Card.Header>
      <Card.Title>{goal && goalMode === 'edit' ? 'Current goal' : 'New goal'}</Card.Title>
      {#if goal && goalMode === 'new'}
        <Card.Description>The current goal "{goal.name}" moves to History and can no longer be changed.</Card.Description>
      {:else if !goal}
        <Card.Description>Set a time period and one or more things to do together.</Card.Description>
      {/if}
      {#if goal}
        <Card.Action>
          <Button variant="outline" size="sm" onclick={() => (goalMode = goalMode === 'edit' ? 'new' : 'edit')}>
            {goalMode === 'edit' ? 'New goal' : 'Cancel'}
          </Button>
        </Card.Action>
      {/if}
    </Card.Header>
    <Card.Content>
      {#if goal && goalMode === 'edit'}
        {#key goalDefinition}
          <GoalForm initial={goal} {today} submitLabel="Save goal" pending={saveGoal.isPending} onSubmit={saveGoal.mutate} />
        {/key}
      {:else}
        <GoalForm
          initial={null}
          {template}
          {today}
          submitLabel={goal ? 'Start new goal' : 'Create goal'}
          pending={createGoal.isPending}
          onSubmit={createGoal.mutate}
        />
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title>Group</Card.Title>
      <Card.Description>{formatMembers(group.members.length)}</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-5">
      <form
        class="flex gap-2"
        onsubmit={(e) => {
          e.preventDefault()
          renameGroup.mutate(groupName.trim())
        }}
      >
        <Input maxlength={LIMITS.name} bind:value={groupName} aria-label="Group name" />
        <Button type="submit" class="h-11" disabled={!groupName.trim() || groupName.trim() === group.name || renameGroup.isPending}>
          Rename
        </Button>
      </form>
      <div class="flex flex-col gap-2">
        <Label for="invite-link">Invite link</Label>
        <div class="flex gap-2">
          <Input id="invite-link" readonly value={inviteUrl} onfocus={(e) => e.currentTarget.select()} />
          <Button variant="secondary" size="icon" class="size-11 shrink-0" aria-label="Copy invite link" onclick={copyInvite}>
            {#if inviteFeedback === 'copied'}<CheckIcon />{:else}<CopyIcon />{/if}
          </Button>
          {#if canShare}
            <Button variant="secondary" size="icon" class="size-11 shrink-0" aria-label="Share invite link" onclick={shareInvite}><Share2Icon /></Button>
          {/if}
        </div>
        <span class="sr-only" role="status">{inviteFeedback === 'copied' ? 'Invite link copied' : inviteFeedback === 'renewed' ? 'New invite link created' : ''}</span>
        <div class="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>Anyone with the link can join.</span>
          <button
            type="button"
            class="flex shrink-0 items-center gap-1 rounded-full font-medium hover:text-foreground disabled:opacity-60"
            disabled={resetInvite.isPending}
            onclick={() => (confirmResetInvite = true)}
          >
            {#if inviteFeedback === 'renewed'}<CheckIcon class="size-3.5" />{:else}<RefreshCwIcon class={cn('size-3.5', resetInvite.isPending && 'animate-spin')} />{/if}
            New link
          </button>
        </div>
      </div>
      <ul class="flex flex-col gap-3">
        {#each group.members as member (member.id)}
          <li class="flex items-center gap-3">
            <UserAvatar name={member.name} avatarUrl={member.avatarUrl} />
            <span class="flex min-w-0 flex-1 items-center gap-1.5">
              <span class="truncate text-sm font-medium">{member.name}{member.id === user.id ? ' (you)' : ''}</span>
              {#if member.isAdmin}<AdminShield />{/if}
            </span>
            {#if member.id !== user.id}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger
                  class="-mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label="Manage {member.name}"
                >
                  <EllipsisIcon class="size-4" />
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end" class="w-48 rounded-2xl p-1.5">
                  <DropdownMenu.Item class="rounded-lg" onSelect={() => setRole.mutate({ memberId: member.id, role: member.isAdmin ? 'member' : 'admin' })}>
                    <ShieldIcon />
                    {member.isAdmin ? 'Remove admin' : 'Make admin'}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item class="rounded-lg text-destructive data-highlighted:text-destructive" onSelect={() => (memberToRemove = member)}>
                    <UserMinusIcon class="text-destructive" />
                    Remove from group
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}
          </li>
        {/each}
      </ul>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title>Streaks</Card.Title>
      <Card.Description>Reward members who keep up with an even share of the goal with extra leaderboard points.</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      <label class="flex items-start justify-between gap-4">
        <span>
          <span class="block text-sm font-medium">Streak bonuses</span>
          <span class="block text-xs text-muted-foreground">1.15x after 3 days in a row on pace, up to 1.5x after 10.</span>
        </span>
        <Switch
          class="mt-0.5"
          disabled={setStreaks.isPending}
          aria-describedby="streaks-note"
          bind:checked={() => !!group.streaksEnabled, (on) => (on ? setStreaks.mutate(true) : (confirmStreaksOff = true))}
        />
      </label>
      <p id="streaks-note" class="text-xs text-muted-foreground">
        The bonus only changes the leaderboard. It never counts toward the group's goal. Streaks start from zero the day you turn this on.
        Any activities count and extra work carries over, so nobody needs to do one they cannot.
      </p>
    </Card.Content>
  </Card.Root>

  <!-- Only the group with titles has the Commissioner. The API refuses it to any other. -->
  {#if group.achievementsEnabled}
    <Card.Root>
      <Card.Header>
        <Card.Title>Commissioner</Card.Title>
        <Card.Description>
          An AI that answers in comment threads when a member tags it. While replying it can also give someone a badge, pin a comment, put
          up a banner for the whole group or react to the workout.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        <label class="flex items-start justify-between gap-4">
          <span>
            <span class="block text-sm font-medium">Let members tag @Commissioner</span>
            <span class="block text-xs text-muted-foreground">@commish works too.</span>
          </span>
          <Switch
            class="mt-0.5"
            checked={!!group.commissionerEnabled}
            disabled={setCommissioner.isPending}
            aria-describedby="commissioner-disclosure"
            onCheckedChange={(on) => setCommissioner.mutate(on)}
          />
        </label>
        <p id="commissioner-disclosure" class="text-xs text-muted-foreground">
          Each tag shares members' display names, workout records, group comments and reactions with AI through Cloudflare and OpenAI. When
          any member tags it on a workout that has a photo, it can see that photo too, whoever logged the workout. The Commissioner also keeps
          a memory of this group and its goals. Turning it off removes every badge, pin, banner and reaction it gave.
        </p>
        {#if group.commissionerEnabled}
          <form
            class="flex flex-col gap-2 border-t pt-4"
            onsubmit={(e) => {
              e.preventDefault()
              savePersonality.mutate(personality.trim())
            }}
          >
            <div class="flex items-baseline justify-between gap-3">
              <Label for="commissioner-personality">Personality</Label>
              <span class="text-xs text-muted-foreground">{group.commissionerPersonality ? 'Custom' : 'Default'}</span>
            </div>
            <Textarea
              id="commissioner-personality"
              class="max-h-80 min-h-40 overflow-y-auto"
              maxlength={LIMITS.personality}
              aria-describedby="commissioner-personality-hint"
              bind:value={personality}
            />
            <p id="commissioner-personality-hint" class="text-xs text-muted-foreground">
              Describe who it is and how it talks, in your own words. Example lines help. Whatever you write, it keeps its language clean,
              sticks to the logged numbers and can't change scores.
            </p>
            <div class="flex items-center justify-between gap-3">
              <span class="text-xs text-muted-foreground tabular-nums">
                {personality.length.toLocaleString('en-US')} / {LIMITS.personality.toLocaleString('en-US')}
              </span>
              <div class="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={savePersonality.isPending || (!group.commissionerPersonality && personality.trim() === DEFAULT_PERSONALITY)}
                  onclick={resetPersonality}
                >
                  Reset to default
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savePersonality.isPending || !personality.trim() || personality.trim() === savedPersonality}
                >
                  Save
                </Button>
              </div>
            </div>
          </form>
          <div class="flex flex-col gap-3 border-t pt-4">
            {#if badges.length || pin || banner}
              <ul class="flex flex-col gap-3" aria-label="Badges, pin and banner from the Commissioner">
                {#each badges as badge (badge.id)}
                  <li class="flex items-center gap-2 text-sm">
                    <span class="flex min-w-0 flex-1 flex-col items-start gap-1">
                      <CommissionerBadgeChip {badge} class="max-w-full shrink" />
                      <span class="max-w-full truncate text-xs text-muted-foreground">
                        {memberName(badge.userId)} · {formatExpiry(badge.expiresAt, now)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="-mr-2 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="Remove the {badge.label} badge from {memberName(badge.userId)}"
                      disabled={removeEffect.isPending}
                      onclick={() => removeEffect.mutate([badge.id])}
                    >
                      Remove
                    </Button>
                  </li>
                {/each}
                {#if pin}
                  <li class="flex items-center gap-2 text-sm">
                    <span class="flex min-w-0 flex-1 flex-col gap-1">
                      <span class="flex items-center gap-1.5">
                        <span class="grid size-5 shrink-0 place-items-center rounded-full bg-highlight text-highlight-foreground" aria-hidden="true">
                          <PinIcon class="size-3" />
                        </span>
                        <span class="truncate text-xs font-medium">{pin.body}</span>
                      </span>
                      <span class="truncate text-xs text-muted-foreground">
                        Pinned comment from {memberName(pin.userId)} · {formatExpiry(pin.expiresAt, now)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="-mr-2 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="Unpin the comment from {memberName(pin.userId)}"
                      disabled={removeEffect.isPending}
                      onclick={() => removeEffect.mutate([pin.id])}
                    >
                      Unpin
                    </Button>
                  </li>
                {/if}
                {#if banner}
                  <li class="flex items-center gap-2 text-sm">
                    <span class="flex min-w-0 flex-1 flex-col gap-1">
                      <span class="flex items-center gap-1.5">
                        <span class="grid size-5 shrink-0 place-items-center rounded-full bg-highlight text-highlight-foreground" aria-hidden="true">
                          <MegaphoneIcon class="size-3" />
                        </span>
                        <span class="truncate text-xs font-medium">{banner.body}</span>
                      </span>
                      <span class="truncate text-xs text-muted-foreground">Banner · up until each member closes it</span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="-mr-2 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="Remove the banner for everyone"
                      disabled={removeEffect.isPending}
                      onclick={() => removeEffect.mutate([banner.id])}
                    >
                      Remove
                    </Button>
                  </li>
                {/if}
              </ul>
            {/if}
            <div class="flex items-center justify-between gap-3">
              <span class="text-xs text-muted-foreground">Take back every badge, pin, banner and reaction it has given. Its replies stay.</span>
              <Button variant="outline" size="sm" class="shrink-0" disabled={clearEffects.isPending} onclick={() => (confirmClearEffects = true)}>
                Remove all
              </Button>
            </div>
          </div>
          <div class="flex items-center justify-between gap-3 border-t pt-4">
            <span class="text-xs text-muted-foreground">Make it forget what it remembers about this group and its goals.</span>
            <Button variant="outline" size="sm" class="shrink-0" disabled={clearMemory.isPending} onclick={() => (confirmClearMemory = true)}>
              Clear memory
            </Button>
          </div>
        {/if}
      </Card.Content>
    </Card.Root>
  {/if}
</div>

<ConfirmDialog
  bind:open={() => memberToRemove !== null, (open) => !open && (memberToRemove = null)}
  title="Remove {memberToRemove?.name}?"
  description="This also deletes everything they logged, commented and reacted in this group. They can join again with the invite link."
  confirmLabel="Remove"
  onConfirm={() => memberToRemove && removeMember.mutate(memberToRemove.id)}
/>

<ConfirmDialog
  bind:open={confirmStreaksOff}
  title="Turn off streaks?"
  description="Everyone loses their streak and bonus points in the current goal. If you turn streaks back on, they start from zero. Past goals keep theirs."
  confirmLabel="Turn off"
  onConfirm={() => setStreaks.mutate(false)}
/>

<ConfirmDialog
  bind:open={confirmResetInvite}
  title="Create a new invite link?"
  description="The current link stops working. Current members stay in the group."
  confirmLabel="Create new link"
  onConfirm={() => resetInvite.mutate()}
/>

<ConfirmDialog
  bind:open={confirmClearEffects}
  title="Remove everything the Commissioner gave?"
  description="Every badge, the pinned comment, the banner and its reactions to workouts go away for the whole group. Its replies stay. You cannot undo this."
  confirmLabel="Remove all"
  onConfirm={() => clearEffects.mutate(undefined)}
/>

<ConfirmDialog
  bind:open={confirmResetPersonality}
  title="Reset the Commissioner's personality?"
  description="Your version is replaced with the default. Its memory, replies and badges stay. You cannot undo this."
  confirmLabel="Reset to default"
  onConfirm={() => savePersonality.mutate(null)}
/>

<ConfirmDialog
  bind:open={confirmClearMemory}
  title="Clear the Commissioner's memory?"
  description="It forgets what it remembers about this group and its goals. Replies it already posted stay. You cannot undo this."
  confirmLabel="Clear memory"
  onConfirm={() => clearMemory.mutate()}
/>
