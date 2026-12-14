<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import PinIcon from '@lucide/svelte/icons/pin'
  import type { CommissionerPin, GroupDetail, User } from '$shared/api'
  import { COMMISSIONER_NAME, activePin } from '$lib/commissioner'
  import { memberLabel } from '$lib/format'
  import { cn } from '$lib/utils'

  let { group, now, user, onOpen, class: className }: {
    group: GroupDetail
    now: Date
    user: User
    onOpen: (pin: CommissionerPin) => void
    class?: string
  } = $props()

  const pin = $derived(activePin(group, now))
  const membersById = $derived(new Map(group.members.map((m) => [m.id, m])))
  const author = $derived(pin ? memberLabel(membersById, pin.userId, user.id) : '')
</script>

{#if pin}
  <button
    type="button"
    class={cn('rise-in flex w-full items-center gap-3 rounded-2xl bg-card py-2.5 pr-3 pl-3 text-left text-sm transition-colors hover:bg-accent', className)}
    aria-label="Open the pinned comment from {author}"
    onclick={() => onOpen(pin)}
  >
    <span class="grid size-8 shrink-0 place-items-center rounded-full bg-highlight text-highlight-foreground" aria-hidden="true">
      <PinIcon class="size-4" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="block text-xs text-muted-foreground">Pinned by {COMMISSIONER_NAME}</span>
      <span class="line-clamp-2 break-words"><span class="font-medium">{author}</span> {pin.body}</span>
    </span>
    <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
  </button>
{/if}
