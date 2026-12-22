<script lang="ts">
  import type { Snippet } from 'svelte'
  import TallyGlyph from './TallyGlyph.svelte'

  /** Stands in for a list or a page that has nothing to show yet. */
  let { children }: { children: Snippet } = $props()
</script>

<div class="rise-in flex flex-col items-center gap-3 rounded-card bg-card px-6 py-9 text-center shadow-card">
  <span class="grid size-11 place-items-center rounded-full bg-secondary text-muted-foreground"><TallyGlyph class="size-6" draw /></span>
  <p class="max-w-72 text-sm text-muted-foreground">{@render children()}</p>
</div>
