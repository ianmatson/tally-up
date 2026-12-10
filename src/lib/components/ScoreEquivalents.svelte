<script lang="ts">
  import type { Component } from '$shared/api'
  import { formatAmount, unitFor } from '$shared/units'
  import PillSelect from '$lib/components/PillSelect.svelte'

  type Activity = Pick<Component, 'id' | 'name' | 'unit' | 'target' | 'weight'>

  const equivalentFormat = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 3,
    maximumSignificantDigits: 3,
    roundingPriority: 'morePrecision',
  })

  let { activities }: { activities: Activity[] } = $props()

  let baseId = $state('')
  // Shares are weights over their total, so the total cancels out of every ratio and raw weights compare the same.
  const scorePerUnit = (activity: Activity) => activity.weight / activity.target
  const options = $derived(activities.map((a) => ({ value: a.id, label: a.name })))
  const base = $derived(activities.find((a) => a.id === baseId) ?? activities[0])
</script>

{#if base}
  <div>
    <div class="flex items-center justify-between gap-3">
      <h3 class="text-sm font-semibold">Score equivalents</h3>
      <PillSelect bind:value={() => base.id, (id) => (baseId = id)} {options} label="Compare activity" size="sm" />
    </div>
    <table class="mt-2 w-full text-sm">
      <caption class="pb-2 text-left text-muted-foreground wrap-anywhere">
        Same score as {formatAmount(1, base.unit)} of {base.name} before activity caps apply. Amounts are rounded.
      </caption>
      <thead>
        <tr class="border-b text-xs text-muted-foreground">
          <th scope="col" class="py-2 pr-3 text-left font-medium">Activity</th>
          <th scope="col" class="py-2 text-right font-medium">Equivalent amount</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        {#each activities.filter((a) => a.id !== base.id) as activity (activity.id)}
          {@const amount = scorePerUnit(base) / scorePerUnit(activity)}
          <tr>
            <th scope="row" class="py-2 pr-3 text-left font-medium wrap-anywhere">{activity.name}</th>
            <td class="tabular py-2 text-right wrap-anywhere">{equivalentFormat.format(amount)} {unitFor(activity.unit, amount)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
