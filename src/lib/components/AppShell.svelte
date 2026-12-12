<script lang="ts">
  import type { Snippet } from 'svelte'
  import { lockDocument, registerScroller } from '$lib/page-scroll'

  /** `overlay` is laid out over the scrolling page, outside it, so it never depends on viewport-fixed positioning. */
  let { children, overlay }: { children: Snippet; overlay?: Snippet } = $props()
</script>

<div class="relative h-dvh overflow-hidden" {@attach lockDocument}>
  <div class="h-full overflow-x-hidden overflow-y-auto outline-none" tabindex="-1" {@attach registerScroller}>
    {@render children()}
  </div>
  {@render overlay?.()}
</div>
