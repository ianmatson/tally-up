<script lang="ts">
  import CrownIcon from '@lucide/svelte/icons/crown'

  let { count }: { count: number } = $props()
</script>

<span
  class="inline-flex h-5 shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground"
  aria-label="{count} {count === 1 ? 'crown' : 'crowns'}"
>
  <span class="grid size-4 place-items-center rounded-full bg-highlight text-highlight-foreground" aria-hidden="true"><CrownIcon class="size-2.5" strokeWidth={2.5} /></span>
  {#if count > 1}<span class="tabular">{count}</span>{/if}
</span>
