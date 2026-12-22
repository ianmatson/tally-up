<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query'
  import type { User } from '$shared/api'
  import type { GoalTemplate } from '$shared/goal-template'
  import { LIMITS } from '$shared/limits'
  import { createGroup } from '$lib/api'
  import AppHeader from '$lib/components/AppHeader.svelte'
  import AppShell from '$lib/components/AppShell.svelte'
  import GoalTemplateCard from '$lib/components/GoalTemplateCard.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Skeleton } from '$lib/components/ui/skeleton'
  import { formatMembers, initials } from '$lib/format'
  import { groupsQuery } from '$lib/queries'
  import { navigate, router } from '$lib/router.svelte'

  /** Where a goal from a link goes: into a new group, or one this person already runs. */
  let { user, template }: { user: User; template: GoalTemplate } = $props()

  const queryClient = useQueryClient()
  const groups = createQuery(groupsQuery)
  const ownGroups = $derived(groups.data?.filter((group) => group.isAdmin) ?? [])
  const formHref = (groupId: string) => `/g/${groupId}/admin${router.url.search}`

  let newGroupName = $state('')
  const create = createMutation(() => ({
    mutationFn: createGroup,
    onSuccess: ({ id }) => {
      queryClient.invalidateQueries({ queryKey: groupsQuery().queryKey })
      navigate(formHref(id), { replace: true })
    },
  }))

  function submit(event: SubmitEvent) {
    event.preventDefault()
    if (newGroupName.trim()) create.mutate(newGroupName.trim())
  }
</script>

<AppShell>
<AppHeader {user} />

<main class="mx-auto flex max-w-xl flex-col gap-6 px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6">
  <h1 class="rise-in page-title">Start this goal</h1>
  <GoalTemplateCard {template} />

  <section class="rounded-card bg-card shadow-card p-5" aria-labelledby="create-heading">
    <h2 id="create-heading" class="font-semibold tracking-tight">Start it with a new group</h2>
    <p class="mt-1 text-sm text-muted-foreground">You can change the targets and dates next, then invite friends with a link.</p>
    <form class="mt-4 flex gap-2" onsubmit={submit}>
      <Input placeholder="Group name" maxlength={LIMITS.name} bind:value={newGroupName} aria-label="Group name" />
      <Button type="submit" class="h-11" disabled={!newGroupName.trim() || create.isPending}>Continue</Button>
    </form>
  </section>

  {#if groups.isPending}
    <Skeleton class="h-[4.5rem] rounded-card" />
  {:else if groups.isError}
    <LoadError message="Could not load your groups." onRetry={() => groups.refetch()} />
  {:else if ownGroups.length}
    <section class="flex flex-col gap-2" aria-labelledby="own-heading">
      <h2 id="own-heading" class="text-sm font-medium text-muted-foreground">Or use a group you run</h2>
      {#each ownGroups as group (group.id)}
        <a href={formHref(group.id)} class="press flex items-center gap-3 rounded-card bg-card px-4 py-4 shadow-card hover:bg-accent">
          <span class="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold">{initials(group.name)}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{group.name}</span>
            <span class="block text-sm text-muted-foreground">{formatMembers(group.memberCount)}</span>
          </span>
          <ChevronRightIcon class="size-5 text-muted-foreground" />
        </a>
      {/each}
    </section>
  {/if}
</main>
</AppShell>
