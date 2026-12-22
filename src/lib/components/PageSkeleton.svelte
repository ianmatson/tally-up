<script lang="ts">
  import type { GroupTab } from '$lib/router.svelte'

  /** Holds the shape of a tab while its goal loads, so the page settles into place instead of jumping. */
  let { tab }: { tab: GroupTab } = $props()

  const CARD = 'sheen rounded-card bg-card p-4 shadow-card sm:p-5'
  const BAR = 'block rounded-full bg-secondary'
  const width = $derived(tab === 'dashboard' || tab === 'you' ? 'max-w-xl lg:max-w-none' : tab === 'feed' ? 'max-w-xl' : 'max-w-2xl')
</script>

{#snippet feed(rows: number)}
  <div class="{CARD} flex flex-col gap-6">
    {#each { length: rows } as _, i (i)}
      <div class="flex gap-3">
        <span class="{BAR} size-6 shrink-0"></span>
        <span class="flex flex-1 flex-col gap-2 pt-1.5">
          <span class="{BAR} h-3" style="width: {[78, 62, 70][i % 3]}%"></span>
          <span class="{BAR} h-2 w-24"></span>
        </span>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet chart()}
  <div class={CARD}>
    <span class="{BAR} h-2.5 w-20"></span>
    <span class="{BAR} mt-3 h-9 w-28"></span>
    <span class="{BAR} mt-4 h-5 w-36"></span>
    <span class="mt-6 flex h-44 flex-col justify-between">
      {#each { length: 3 } as _, i (i)}<span class="{BAR} h-px w-full"></span>{/each}
    </span>
  </div>
{/snippet}

{#snippet bars(rows: number)}
  <div class="{CARD} flex flex-col gap-6">
    <span class="{BAR} h-4 w-32"></span>
    {#each { length: rows } as _, i (i)}
      <span class="flex flex-col gap-2.5">
        <span class="flex justify-between"><span class="{BAR} h-3 w-20"></span><span class="{BAR} h-3 w-24"></span></span>
        <span class="{BAR} h-2.5 w-full"></span>
        <span class="{BAR} h-2 w-28"></span>
      </span>
    {/each}
  </div>
{/snippet}

<div class="appear mx-auto {width} [animation-delay:120ms]" aria-busy="true" aria-label="Loading">
  <div class="flex flex-col gap-3 pt-6 pb-6">
    <span class="sheen block h-7 w-44 rounded-full bg-card"></span>
    <span class="sheen block h-3 w-56 rounded-full bg-card"></span>
  </div>
  {#if tab === 'dashboard' || tab === 'you'}
    <div class="grid gap-3 lg:grid-cols-2 lg:gap-4">
      {#if tab === 'dashboard'}{@render chart()}{@render bars(3)}{:else}{@render bars(4)}{@render chart()}{/if}
    </div>
  {:else if tab === 'leaderboard'}
    <div class="flex flex-col gap-2">
      {@render chart()}
      {#each { length: 4 } as _, i (i)}
        <div class="{CARD} flex items-center gap-3">
          <span class="{BAR} size-8 shrink-0"></span>
          <span class="flex flex-1 flex-col gap-2.5"><span class="{BAR} h-3 w-24"></span><span class="{BAR} h-1.5 w-full"></span></span>
        </div>
      {/each}
    </div>
  {:else if tab === 'feed'}
    <div class="flex flex-col gap-5">{@render feed(3)}{@render feed(4)}</div>
  {:else}
    <div class="flex flex-col gap-3">{@render bars(1)}{@render bars(3)}</div>
  {/if}
</div>
