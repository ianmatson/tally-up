<script lang="ts">
  import BotIcon from '@lucide/svelte/icons/bot'
  import type { MentionOption } from '$lib/mentions'
  import { cn } from '$lib/utils'
  import UserAvatar from './UserAvatar.svelte'

  let { id, options, active, onSelect, onHover, class: className = 'absolute inset-x-4 bottom-full z-10 mb-2' }: {
    id: string
    options: MentionOption[]
    active: number
    onSelect: (option: MentionOption) => void
    onHover: (index: number) => void
    /** Where the list sits. By default it floats above the field's form. */
    class?: string
  } = $props()

  let list = $state<HTMLUListElement | null>(null)

  $effect(() => {
    list?.children[active]?.scrollIntoView({ block: 'nearest' })
  })
</script>

<!-- Focus stays in the composer: it owns the keyboard and points here with aria-activedescendant. -->
<ul
  bind:this={list}
  {id}
  role="listbox"
  aria-label="Tag someone"
  class={cn('max-h-[min(12.75rem,40dvh)] overflow-y-auto overscroll-contain rounded-2xl border bg-popover p-1 text-popover-foreground shadow-lg', className)}
  onmousedown={(event) => event.preventDefault()}
>
  {#each options as option, index (option.handle)}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <li
      id="{id}-{index}"
      role="option"
      aria-selected={index === active}
      class={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-sm', index === active && 'bg-accent')}
      onclick={() => onSelect(option)}
      onpointermove={() => index !== active && onHover(index)}
    >
      {#if option.ai}
        <span class="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground" aria-hidden="true">
          <BotIcon class="size-3.5" />
        </span>
      {:else}
        <UserAvatar name={option.name} avatarUrl={option.avatarUrl} size="sm" />
      {/if}
      <span class="min-w-0 flex-1 truncate font-medium">{option.name}</span>
      <span class="shrink-0 text-xs text-muted-foreground">{option.handle}</span>
    </li>
  {/each}
</ul>
