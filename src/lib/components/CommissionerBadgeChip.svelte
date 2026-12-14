<script lang="ts">
  import type { CommissionerBadge } from '$shared/api'
  import { COMMISSIONER_NAME } from '$lib/commissioner'
  import { cn } from '$lib/utils'

  // `compact` keeps only the emoji, for the feed, where a name sits in running text and repeats down the page.
  let { badge, compact = false, class: className }: { badge: CommissionerBadge; compact?: boolean; class?: string } = $props()

  const TONES: Record<CommissionerBadge['color'], string> = {
    gold: 'bg-amber-400/25 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200',
    blue: 'bg-blue-500/15 text-blue-900 dark:bg-blue-400/15 dark:text-blue-200',
    green: 'bg-emerald-500/15 text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-200',
    purple: 'bg-violet-500/15 text-violet-900 dark:bg-violet-400/15 dark:text-violet-200',
    red: 'bg-red-500/15 text-red-900 dark:bg-red-400/15 dark:text-red-200',
  }
</script>

<span
  class={cn(
    'inline-flex max-w-40 shrink-0 items-center gap-1 rounded-full align-middle text-[11px] leading-none font-semibold',
    compact ? 'size-[1.125rem] justify-center' : 'h-5 px-1.5',
    TONES[badge.color] ?? TONES.gold,
    className,
  )}
  title="{badge.label} · badge from {COMMISSIONER_NAME}"
>
  <span class={compact ? 'text-[11px]' : 'text-xs'} aria-hidden="true">{badge.emoji}</span>
  <span class={compact ? 'sr-only' : 'truncate'}>{badge.label}</span>
  <span class="sr-only">badge from {COMMISSIONER_NAME}</span>
</span>
