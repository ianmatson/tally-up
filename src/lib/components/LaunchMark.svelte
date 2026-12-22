<script lang="ts">
  import BrandMark from './BrandMark.svelte'

  /** Fills the screen while the app finds out who is here. Waits a moment first, so a quick start never flashes it. */
  let { label = 'Loading' }: { label?: string } = $props()
</script>

<div class="appear grid min-h-dvh place-items-center [animation-delay:150ms]" role="status" aria-label={label}>
  <BrandMark size="lg" draw />
</div>
