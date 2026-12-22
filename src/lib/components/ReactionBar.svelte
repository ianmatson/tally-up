<script lang="ts">
  import BotIcon from '@lucide/svelte/icons/bot'
  import PlusIcon from '@lucide/svelte/icons/plus'
  import SmilePlusIcon from '@lucide/svelte/icons/smile-plus'
  import { createMutation, useQueryClient } from '@tanstack/svelte-query'
  import type { Entry, GroupDetail, Member } from '$shared/api'
  import { normalizeReaction, QUICK_REACTIONS } from '$shared/social'
  import { api } from '$lib/api'
  import { COMMISSIONER_NAME, canRemoveEffect, reactionChips } from '$lib/commissioner'
  import { removeEffects } from '$lib/commissioner-effects'
  import { memberLabel } from '$lib/format'
  import { ENTRY_EDIT_KEY, goalQuery, patchEntry } from '$lib/queries'
  import { withReaction } from '$lib/social'
  import * as Popover from '$lib/components/ui/popover'
  import EmojiPicker from './EmojiPicker.svelte'
  import { cn } from '$lib/utils'

  let { entry, group, goalId, userId, membersById }: {
    entry: Entry
    group: GroupDetail
    goalId: string
    userId: string
    membersById: Map<string, Member>
  } = $props()

  const queryClient = useQueryClient()
  const HOLD_MS = 450
  const HOLD_SLOP_PX = 8
  let pickerOpen = $state(false)
  let showAll = $state(false)
  let heldEmoji = $state<string | null>(null)
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let heldClick = false
  let holdStart = { x: 0, y: 0 }

  const toggle = createMutation(() => ({
    mutationKey: ENTRY_EDIT_KEY,
    mutationFn: ({ emoji, on }: { emoji: string; on: boolean }) =>
      api(`/entries/${entry.id}/reactions/${encodeURIComponent(emoji)}`, { method: on ? 'PUT' : 'DELETE' }),
    onMutate: async ({ emoji, on }) => {
      // Only the logs under the goal: its scores have no reactions, and may be loading someone's new log.
      const goalKey = goalQuery(goalId).queryKey
      await queryClient.cancelQueries({ queryKey: goalKey, predicate: (query) => query.queryKey.length > goalKey.length })
      patchEntry(goalId, entry.id, (e) => ({ ...e, reactions: withReaction(e.reactions, emoji, userId, on) }))
    },
    onError: () => queryClient.invalidateQueries({ queryKey: goalQuery(goalId).queryKey }),
  }))

  // The Commissioner's reactions sit beside everyone else's. Admins and the workout's owner can take them back.
  const chips = $derived(reactionChips(entry, !!group.commissionerEnabled))
  const canRemoveCommissioner = $derived(canRemoveEffect(group, entry.userId, userId))
  const removeCommissioner = createMutation(() => removeEffects(queryClient, group.id))

  const mine = (emoji: string) => entry.reactions.some((r) => r.emoji === emoji && r.userIds.includes(userId))
  const react = (emoji: string) => toggle.mutate({ emoji, on: !mine(emoji) })

  function pick(emoji: string) {
    if (emoji) react(normalizeReaction(emoji))
    pickerOpen = false
  }
  const nameList = (ids: string[]) => ids.map((id) => memberLabel(membersById, id, userId))
  const names = (chip: { userIds: string[]; commissionerIds: string[] }) =>
    [...(chip.commissionerIds.length ? [COMMISSIONER_NAME] : []), ...nameList(chip.userIds)].join(', ')

  function startHold(event: PointerEvent, emoji: string) {
    clearTimeout(holdTimer)
    heldClick = false
    holdStart = { x: event.clientX, y: event.clientY }
    holdTimer = setTimeout(() => {
      heldEmoji = emoji
      heldClick = true
    }, HOLD_MS)
  }

  const endHold = () => clearTimeout(holdTimer)

  function keyReaction(event: KeyboardEvent, emoji: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (!event.repeat) react(emoji)
  }

  function moveHold(event: PointerEvent) {
    if (Math.hypot(event.clientX - holdStart.x, event.clientY - holdStart.y) > HOLD_SLOP_PX) endHold()
  }

  function tapReaction(event: MouseEvent, emoji: string) {
    event.preventDefault()
    if (heldClick) heldClick = false
    else react(emoji)
  }
</script>

<div class="flex flex-wrap items-center gap-1.5">
  {#each chips as reaction (reaction.emoji)}
    {@const pressed = reaction.userIds.includes(userId)}
    {@const fromCommissioner = reaction.commissionerIds.length > 0}
    <Popover.Root bind:open={() => heldEmoji === reaction.emoji, (open) => !open && (heldEmoji = null)}>
      <Popover.Trigger
        class={cn(
          'flex h-7 items-center gap-1 rounded-full px-2 text-sm transition-[background-color,transform] duration-150 select-none [-webkit-touch-callout:none] active:scale-95',
          pressed ? 'bg-highlight text-highlight-foreground' : 'bg-secondary hover:bg-accent',
        )}
        aria-pressed={pressed}
        aria-label="{reaction.emoji} from {names(reaction)}"
        title={names(reaction)}
        onpointerdown={(event) => startHold(event, reaction.emoji)}
        onpointermove={moveHold}
        onpointerup={endHold}
        onpointerleave={endHold}
        onpointercancel={endHold}
        oncontextmenu={(event) => event.preventDefault()}
        onkeydown={(event) => keyReaction(event, reaction.emoji)}
        onclick={(event) => tapReaction(event, reaction.emoji)}
      >
        <span class="text-[0.95rem] leading-none">{reaction.emoji}</span>
        {#if fromCommissioner}<BotIcon class="size-3.5 opacity-70" aria-hidden="true" />{/if}
        {#if reaction.userIds.length}<span class="tabular text-xs font-semibold">{reaction.userIds.length + (fromCommissioner ? 1 : 0)}</span>{/if}
      </Popover.Trigger>
      <Popover.Content align="start" side="top" collisionPadding={12} class="w-auto max-w-64 gap-1 rounded-2xl px-3.5 py-2.5" onOpenAutoFocus={(event) => event.preventDefault()}>
        <p class="text-xs text-muted-foreground">Reacted with {reaction.emoji}</p>
        <ul class="flex flex-col gap-0.5">
          {#if fromCommissioner}
            <li class="flex items-center gap-1 font-medium">
              {COMMISSIONER_NAME}
              {#if canRemoveCommissioner}
                <button
                  type="button"
                  class="-my-1 -mr-2 ml-3 h-7 rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-destructive disabled:opacity-60"
                  aria-label="Remove the {COMMISSIONER_NAME} reaction"
                  disabled={removeCommissioner.isPending}
                  onclick={() => {
                    heldEmoji = null
                    removeCommissioner.mutate(reaction.commissionerIds)
                  }}
                >
                  Remove
                </button>
              {/if}
            </li>
          {/if}
          {#each nameList(reaction.userIds) as name, i (i)}<li class="font-medium">{name}</li>{/each}
        </ul>
      </Popover.Content>
    </Popover.Root>
  {/each}
  <Popover.Root bind:open={pickerOpen} onOpenChange={(open) => open && (showAll = false)}>
    <Popover.Trigger
      class="grid h-7 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-secondary"
      aria-label="Add a reaction"
    >
      <SmilePlusIcon class="size-4" />
    </Popover.Trigger>
    <Popover.Content align="start" collisionPadding={12} class={cn('w-auto rounded-full p-1', showAll && 'panel-expand overflow-hidden rounded-2xl p-0')}>
      {#if showAll}
        <EmojiPicker onPick={pick} />
      {:else}
        <div class="flex gap-0.5">
          {#each QUICK_REACTIONS as emoji (emoji)}
            <button
              type="button"
              class={cn(
                'grid size-8 place-items-center rounded-full text-lg transition-transform duration-150 ease-spring hover:scale-110 hover:bg-accent active:scale-95',
                mine(emoji) && 'bg-highlight',
              )}
              aria-label={mine(emoji) ? `Remove ${emoji}` : `React with ${emoji}`}
              onclick={() => pick(emoji)}
            >
              {emoji}
            </button>
          {/each}
          <button
            type="button"
            class="grid size-8 place-items-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label="More emoji"
            onclick={() => (showAll = true)}
          >
            <PlusIcon class="size-4" />
          </button>
        </div>
      {/if}
    </Popover.Content>
  </Popover.Root>
</div>
