<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check'
  import type { Snippet } from 'svelte'
  import { cn } from '$lib/utils'

  /** A running total. Once it reaches its target it sits in a highlighted pill with a check. */
  let { reached, class: className, children }: { reached: boolean; class?: string; children: Snippet } = $props()
</script>

<span class={cn('font-semibold', reached && 'rounded-full bg-highlight py-0.5 pr-2 pl-1.5 text-highlight-foreground', className)}>
  {#if reached}<CheckIcon class="mr-0.5 inline size-[0.85em] align-[-0.08em]" strokeWidth={3} aria-label="Target reached" />{/if}{@render children()}
</span>
