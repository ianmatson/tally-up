<script lang="ts">
  import type { CommissionerBadge } from '$shared/api'
  import { COMMISSIONER_NAME, formatExpiry } from '$lib/commissioner'
  import * as Popover from '$lib/components/ui/popover'
  import { cn } from '$lib/utils'

  // `compact` keeps only the emoji, for the feed, where a name sits in running text and repeats down the page.
  // `static` drops the tap-for-details popover, for chips that sit inside another button.
  let { badge, compact = false, static: fixed = false, class: className }: {
    badge: CommissionerBadge; compact?: boolean; static?: boolean; class?: string
  } = $props()

  const TONES: Record<CommissionerBadge['color'], string> = {
    gold: 'bg-amber-400/25 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200',
    blue: 'bg-blue-500/15 text-blue-900 dark:bg-blue-400/15 dark:text-blue-200',
    green: 'bg-emerald-500/15 text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-200',
    purple: 'bg-violet-500/15 text-violet-900 dark:bg-violet-400/15 dark:text-violet-200',
    red: 'bg-red-500/15 text-red-900 dark:bg-red-400/15 dark:text-red-200',
  }
  const tone = $derived(TONES[badge.color] ?? TONES.gold)
  const chip = $derived(
    cn(
      'inline-flex max-w-40 shrink-0 items-center gap-1 rounded-full align-middle text-[11px] leading-none font-semibold',
      compact ? 'size-[1.125rem] justify-center' : 'h-5 px-1.5',
      tone,
      className,
    ),
  )
</script>

{#snippet face()}
  <span class={compact ? 'text-[11px]' : 'text-xs'} aria-hidden="true">{badge.emoji}</span>
  <span class={compact ? 'sr-only' : 'truncate'}>{badge.label}</span>
  <span class="sr-only">badge from {COMMISSIONER_NAME}</span>
{/snippet}

{#if fixed}
  <span class={chip} title="{badge.label} · badge from {COMMISSIONER_NAME}">{@render face()}</span>
{:else}
  <Popover.Root>
    <!-- The pseudo-element widens the tap target without moving the text around it. -->
    <Popover.Trigger
      class={cn(
        chip,
        'relative cursor-pointer transition-[filter,transform] duration-150 before:absolute before:-inset-1.5 hover:brightness-110 active:scale-95 data-[state=open]:brightness-110',
      )}
    >
      {@render face()}
    </Popover.Trigger>
    <Popover.Content
      side="top"
      align="start"
      collisionPadding={12}
      class="w-auto max-w-64 min-w-44 gap-2 rounded-2xl px-3.5 py-3"
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      <div class="flex items-center gap-2.5">
        <span class={cn('grid size-9 shrink-0 place-items-center rounded-full text-lg leading-none', tone)} aria-hidden="true">{badge.emoji}</span>
        <Popover.Title class="min-w-0 text-sm leading-snug font-semibold break-words">{badge.label}</Popover.Title>
      </div>
      {#if badge.description}
        <Popover.Description class="text-sm leading-snug break-words text-foreground/90">{badge.description}</Popover.Description>
      {/if}
      <p class="text-xs text-muted-foreground">Badge from {COMMISSIONER_NAME} · {formatExpiry(badge.expiresAt, new Date())}</p>
    </Popover.Content>
  </Popover.Root>
{/if}
