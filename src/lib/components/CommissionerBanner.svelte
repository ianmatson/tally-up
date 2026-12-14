<script lang="ts">
  import BotIcon from '@lucide/svelte/icons/bot'
  import XIcon from '@lucide/svelte/icons/x'
  import { createMutation, useQueryClient } from '@tanstack/svelte-query'
  import type { GroupDetail } from '$shared/api'
  import { api } from '$lib/api'
  import { COMMISSIONER_NAME, activeBanner, withBannerDismissed } from '$lib/commissioner'
  import { refreshEffects } from '$lib/commissioner-effects'
  import { groupQuery } from '$lib/queries'
  import { cn } from '$lib/utils'

  let { group, class: className }: { group: GroupDetail; class?: string } = $props()

  const queryClient = useQueryClient()

  // Closing hides the banner here by id, so a refetch that was already in flight cannot bring it back
  // and a banner that replaces it still shows.
  let closedId = $state<string>()
  const banner = $derived(activeBanner(group))

  const dismiss = createMutation(() => ({
    mutationFn: ({ groupId, bannerId }: { groupId: string; bannerId: string }) =>
      api(`/groups/${groupId}/commissioner/banners/${bannerId}/dismiss`, { method: 'POST' }),
    onMutate: ({ bannerId }) => {
      closedId = bannerId
    },
    onSuccess: (_result, { groupId, bannerId }) => {
      queryClient.setQueryData(groupQuery(groupId).queryKey, (data) => data && withBannerDismissed(data, bannerId))
    },
    // Put it back, then refetch: the usual cause is that the banner was replaced or removed.
    onError: (_error, { groupId, bannerId }) => {
      if (closedId === bannerId) closedId = undefined
      refreshEffects(queryClient, groupId)
    },
  }))
</script>

{#if banner && banner.id !== closedId}
  <section
    class={cn('rise-in flex items-start gap-3 rounded-2xl bg-highlight/20 py-2.5 pr-1.5 pl-3 text-sm', className)}
    aria-label="Banner from {COMMISSIONER_NAME}"
  >
    <span class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-highlight text-highlight-foreground" aria-hidden="true">
      <BotIcon class="size-4" />
    </span>
    <p class="min-w-0 flex-1 break-words">
      <span class="block text-xs text-muted-foreground">{COMMISSIONER_NAME}</span>
      {banner.body}
    </p>
    <button
      type="button"
      class="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      aria-label="Close the banner"
      onclick={() => dismiss.mutate({ groupId: group.id, bannerId: banner.id })}
    >
      <XIcon class="size-4" />
    </button>
  </section>
{/if}
