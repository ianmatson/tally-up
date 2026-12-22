<script lang="ts">
  let { rows }: { rows: number } = $props()

  const BAR = 'block rounded-full bg-secondary'
</script>

<div class="sheen flex flex-col gap-6 rounded-card bg-card p-4 shadow-card sm:p-5">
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
