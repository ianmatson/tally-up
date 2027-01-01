<script lang="ts">
  import FlameIcon from '@lucide/svelte/icons/flame'

  let { days }: { days: number } = $props()
</script>

<span class="inline-flex h-5 shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground" aria-label="{days}-day streak" title="{days}-day streak">
  <span class="grid size-4 place-items-center rounded-full bg-foreground text-background" aria-hidden="true"><FlameIcon class="size-2.5" strokeWidth={2.5} /></span>
  <span class="tabular">{days}</span>
</span>
