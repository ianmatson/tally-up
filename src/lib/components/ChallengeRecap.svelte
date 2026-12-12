<script lang="ts">
  import TrophyIcon from '@lucide/svelte/icons/trophy'
  import CopyIcon from '@lucide/svelte/icons/copy'
  import { toast } from 'svelte-sonner'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import { formatDate, formatDateRange, formatDays, formatNumber, formatShare } from '$lib/format'
  import type { GoalProgress } from '$lib/progress'
  import { challengeRecap } from '$lib/recap'
  import { Button } from './ui/button'
  import HatchTrack from './HatchTrack.svelte'

  let { group, goal, progress }: { group: GroupDetail; goal: GoalDetail; progress: GoalProgress } = $props()

  const recap = $derived(challengeRecap(goal))
  const members = $derived(new Map(group.members.map((m) => [m.id, m.name])))
  const list = new Intl.ListFormat('en')
  const names = (ids: string[]) => list.format(ids.map((id) => members.get(id) ?? 'Former member'))
  const result = $derived(recap.completedOn ? `Completed ${formatDate(recap.completedOn)}` : `${formatShare(Math.min(progress.overallFraction, 0.999))} of goal reached`)
  const highlights = $derived([
    { label: 'MVP', who: names(recap.mvp.ids), value: formatShare(recap.mvp.value) },
    { label: 'Most consistent', who: names(recap.consistent.ids), value: formatDays(recap.consistent.value) },
    { label: 'Biggest day', who: list.format(recap.bestDay.ids.map(formatDate)), value: formatShare(recap.bestDay.value) },
  ].filter((row) => row.who))
  const activities = $derived(progress.components.map(({ component, total, fraction }) => ({
    name: component.name, fraction, amount: `${formatNumber(total)} / ${formatAmount(component.target, component.unit)}`,
  })))

  async function copyRecap() {
    const lines = [
      `${group.name} · ${goal.name}`, formatDateRange(goal.startDate, goal.endDate), result,
      ...activities.map((a) => `${a.name} · ${a.amount}`),
      ...highlights.map((h) => `${h.label} · ${h.who} · ${h.value}`),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast.success('Recap copied')
    } catch {
      toast.error('Could not copy the recap')
    }
  }
</script>

<section class="rise-in rounded-card bg-card p-4 sm:p-5" aria-labelledby="recap">
  <div class="flex items-center gap-3">
    <span class="grid size-11 shrink-0 place-items-center rounded-full bg-highlight text-highlight-foreground"><TrophyIcon class="size-5" /></span>
    <div>
      <h2 id="recap" class="text-sm text-muted-foreground">Challenge recap</h2>
      <p class="text-2xl font-semibold tracking-tight">{result}</p>
    </div>
  </div>
  <p class="mt-3 text-sm text-muted-foreground">
    {recap.contributors} {recap.contributors === 1 ? 'participant' : 'participants'} · {formatDays(recap.activeDays)} of activity
  </p>
  <ul class="my-5 space-y-3">
    {#each activities as activity}
      <li class="space-y-1.5">
        <div class="flex justify-between gap-2 text-sm">
          <span class="font-medium">{activity.name}</span>
          <span class="tabular text-right">{activity.amount}</span>
        </div>
        <HatchTrack value={activity.fraction} label={activity.name} size="sm" />
      </li>
    {/each}
  </ul>
  <dl class="divide-y border-t">
    {#each highlights as row}
      <div class="py-2.5">
        <dt class="text-xs text-muted-foreground">{row.label}</dt>
        <dd class="flex justify-between gap-3 text-sm font-medium"><span class="break-words">{row.who}</span><span class="shrink-0 tabular">{row.value}</span></dd>
      </div>
    {/each}
  </dl>
  <div class="mt-3 flex flex-wrap gap-2">
    <Button size="sm" variant="secondary" onclick={copyRecap}><CopyIcon /> Copy recap</Button>
    <Button size="sm" variant="outline" href="/g/{group.id}/leaderboard?goal={goal.id}">Leaderboard</Button>
  </div>
</section>
