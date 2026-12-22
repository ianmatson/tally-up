<script lang="ts">
  import type { GoalTemplate } from '$shared/goal-template'
  import { formatAmount } from '$shared/units'

  let { template }: { template: GoalTemplate } = $props()
</script>

<section class="rounded-card bg-card p-5 text-left shadow-card" aria-label="The goal">
  <h2 class="font-semibold tracking-tight wrap-anywhere">{template.name}</h2>
  <p class="mt-0.5 text-sm text-muted-foreground">{template.days} {template.days === 1 ? 'day' : 'days'}</p>
  <ul class="mt-3 flex flex-col divide-y text-sm">
    {#each template.activities as activity, i (i)}
      <li class="flex items-baseline justify-between gap-3 py-2 last:pb-0">
        <span class="min-w-0 wrap-anywhere">{activity.name}</span>
        <span class="tabular shrink-0 font-medium">{formatAmount(activity.target, activity.unit)}</span>
      </li>
    {/each}
  </ul>
</section>
