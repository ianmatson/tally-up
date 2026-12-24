<script lang="ts">
  import MedalIcon from '@lucide/svelte/icons/medal'
  import TrophyIcon from '@lucide/svelte/icons/trophy'
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left'
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right'
  import CopyIcon from '@lucide/svelte/icons/copy'
  import { toast } from 'svelte-sonner'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import { formatDate, formatDateRange, formatDays, formatNumber, formatShare } from '$lib/format'
  import type { GoalProgress } from '$lib/progress'
  import { challengeRecap, crewAwards } from '$lib/recap'
  import { Button } from './ui/button'
  import HatchTrack from './HatchTrack.svelte'
  import TallyGlyph from './TallyGlyph.svelte'

  let { group, goal, progress, userId }: { group: GroupDetail; goal: GoalDetail; progress: GoalProgress; userId: string } = $props()

  let position = $state(0)
  const ended = $derived(goal.archived || progress.phase === 'finished')
  const crew = $derived(ended && goal.crew ? crewAwards(goal.crew) : [])
  const pages = $derived([
    'Group finish', 'Your rhythm', 'Your totals', 'Your title', 'Group totals',
    ...(crew.length ? ['Team awards'] : []), 'Final summary',
  ])
  const page = $derived(Math.min(position, pages.length - 1))
  const recap = $derived(challengeRecap(goal, userId, group.members.length))
  const personal = $derived(recap.personal)
  const title = $derived(recap.titles.get(userId))
  const roster = $derived([...recap.titles].map(([id, honor]) => ({
    ...honor, id, member: members.get(id) ?? 'Former member',
  })).sort((a, b) => a.member.localeCompare(b.member)))
  const personalActivities = $derived(goal.components.flatMap((component) => {
    const amount = personal.amounts.get(component.id)
    return amount === undefined ? [] : [{ name: component.name, amount: formatAmount(amount, component.unit) }]
  }))
  const members = $derived(new Map(group.members.map((m) => [m.id, m.name])))
  const list = new Intl.ListFormat('en')
  const names = (ids: string[]) => list.format(ids.map((id) => members.get(id) ?? 'Former member'))
  const goalPercent = $derived(formatShare(recap.completedOn ? 1 : Math.min(progress.overallFraction, 0.999)))
  const result = $derived(recap.completedOn ? `Completed ${formatDate(recap.completedOn)}` : `${goalPercent} of goal reached`)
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
      ...crew.map((award) => `${award.name} · ${names(award.ids)} · ${award.reason}`),
      ...(ended ? roster.map((row) => `${row.member} · ${row.name} · ${row.reason}`) : []),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast.success('Recap copied')
    } catch {
      toast.error('Could not copy the recap')
    }
  }
</script>

{#snippet activityTotals()}
  <ul class="space-y-3">
    {#each activities as activity}
      <li class="space-y-1.5">
        <div class="flex justify-between gap-2 text-sm">
          <span class="min-w-0 wrap-anywhere font-medium">{activity.name}</span>
          <span class="tabular text-right">{activity.amount}</span>
        </div>
        <HatchTrack value={activity.fraction} label={activity.name} size="sm" />
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet awards(summary = false)}
  <dl class="divide-y border-t">
    {#each highlights as row}
      <div class="py-2.5">
        <dt class={summary ? 'summary-meta text-xs' : 'text-xs text-muted-foreground'}>{row.label}</dt>
        <dd class="flex justify-between gap-3 text-sm font-medium">
          <span class="min-w-0 wrap-anywhere">{row.who}</span><span class="shrink-0 tabular">{row.value}</span>
        </dd>
      </div>
    {/each}
  </dl>
{/snippet}

<section class="rise-in rounded-card bg-card shadow-card p-4 sm:p-5" aria-labelledby="recap">
  {#if ended}
    <div class="flex items-center justify-between gap-3">
      <h2 id="recap" class="font-semibold">Challenge recap</h2>
      <span aria-hidden="true" class="tabular text-sm text-muted-foreground">{page + 1} / {pages.length}</span>
    </div>
    <div class="my-3 flex gap-1.5" aria-hidden="true">
      {#each pages as title, index (title)}
        <span class={index <= page ? 'h-1 flex-1 rounded-full bg-foreground transition-colors duration-300' : 'h-1 flex-1 rounded-full bg-secondary transition-colors duration-300'}></span>
      {/each}
    </div>
    <p class="sr-only" aria-live="polite">Page {page + 1} of {pages.length}. {pages[page]}.</p>
    {#key page}
      <div class="recap-page relative flex min-h-88 min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl p-5 sm:p-7" class:hero={page === 0} class:personal-page={page === 1} class:title-page={page === 3} class:crew-page={pages[page] === 'Team awards'} class:summary-page={pages[page] === 'Final summary'} data-page={page}>
        <!-- Laid out like a poster: the label at the top, the news at the bottom. -->
        <h3 class="mb-auto pb-4 text-sm font-semibold">{pages[page]}</h3>
        {#if page === 0}
          <TallyGlyph class="pointer-events-none absolute -top-10 -right-12 size-64 opacity-[0.09] sm:size-80" draw />
          <p class="display-stat">{goalPercent}</p>
          {#if recap.completedOn}
            <p class="font-semibold">{result}</p>
          {:else}
            <p class="font-semibold">of the goal reached</p>
          {/if}
          <p class="text-sm">{recap.contributors} {recap.contributors === 1 ? 'participant' : 'participants'} · {formatDays(recap.activeDays)} of activity</p>
          {#if recap.completedOn}<p class="text-sm">The group chat can finally rest.</p>{/if}
        {:else if page === 1}
          <p class="display-stat">{formatDays(personal.activeDays)}</p>
          <p class="font-semibold">with activity logged</p>
          {#if personal.logs}
            <p class="text-sm">{formatNumber(personal.logs)} {personal.logs === 1 ? 'log' : 'logs'} · {formatDays(personal.longestStreak)} in a row at your best</p>
            {#if personal.bestDay.ids.length}
              <p class="text-sm"><strong>Biggest push</strong> · {list.format(personal.bestDay.ids.map(formatDate))} · {formatShare(personal.bestDay.value)} of the goal per day</p>
            {/if}
          {:else}
            <p class="text-sm">Your tally stayed at zero this time.</p>
          {/if}
        {:else if page === 2}
          {#if personalActivities.length}
            <p class="text-lg font-semibold">{formatShare(personal.contribution)} of the group goal credited to you</p>
            <dl class="divide-y border-t">
              {#each personalActivities as activity}
                <div class="flex justify-between gap-3 py-2.5 text-sm">
                  <dt class="min-w-0 wrap-anywhere">{activity.name}</dt>
                  <dd class="tabular text-right font-medium">{activity.amount}</dd>
                </div>
              {/each}
            </dl>
          {:else}
            <p class="text-sm">You had no activity to total up.</p>
          {/if}
        {:else if page === 3}
          {#if title}
            <MedalIcon class="size-10" aria-hidden="true" />
            <p class="title-reveal wrap-anywhere">{title.name}</p>
            <p class="font-medium">{title.reason}.</p>
          {:else}
            <p class="text-lg font-semibold">Workout titles go to members who logged activity.</p>
          {/if}
        {:else if page === 4}
          {@render activityTotals()}
        {:else if pages[page] === 'Team awards'}
          <ul class="grid gap-2.5" aria-label="Team award winners">
            {#each crew as award (award.name)}
              <li class="crew-award min-w-0 rounded-xl p-3">
                <p class="wrap-anywhere text-lg font-semibold leading-tight">{award.name}</p>
                <p class="wrap-anywhere text-sm font-medium">{names(award.ids)}</p>
                <p class="crew-reason mt-1 text-xs">{award.reason}</p>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="summary-name wrap-anywhere">{goal.name}</p>
          <p class="summary-meta text-sm">{group.name} · {formatDateRange(goal.startDate, goal.endDate)}</p>
          <dl class="summary-stats grid grid-cols-3 gap-2 rounded-xl p-3 sm:p-4">
            <div><dt>Group goal</dt><dd>{goalPercent}</dd></div>
            <div><dt>Active days</dt><dd>{recap.activeDays}</dd></div>
            <div><dt>Contributors</dt><dd>{recap.contributors}</dd></div>
          </dl>
          {#if title}
            <div class="summary-person min-w-0 border-l-2 pl-3">
              <p class="text-sm">Your title</p>
              <p class="wrap-anywhere text-xl font-semibold">{title.name}</p>
              <p class="summary-meta text-sm">{formatShare(personal.contribution)} of the group goal · {formatDays(personal.activeDays)} active</p>
            </div>
          {/if}
          {#if highlights.length}
            {@render awards(true)}
            <details>
              <summary class="cursor-pointer text-sm font-semibold">View member titles ({roster.length})</summary>
              <ul class="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Member titles">
                {#each roster as row (row.id)}
                  <li class="min-w-0 rounded-xl bg-card p-3 text-card-foreground">
                    <p class="wrap-anywhere text-sm">{row.member}</p>
                    <p class="wrap-anywhere font-semibold">{row.name}</p>
                    <p class="text-xs text-muted-foreground">{row.reason}</p>
                  </li>
                {/each}
              </ul>
            </details>
          {:else}
            <p class="summary-meta text-sm">No activity was logged.</p>
          {/if}
        {/if}
      </div>
    {/key}
    <div class="mt-3 flex justify-between gap-2" aria-label="Recap pages" role="group">
      <Button size="sm" variant="outline" class="aria-disabled:opacity-50" aria-disabled={page === 0} onclick={() => position = Math.max(0, page - 1)}><ArrowLeftIcon /> Back</Button>
      <Button size="sm" onclick={() => position = (page + 1) % pages.length}>
        {#if page === pages.length - 1}Replay recap{:else}Next <ArrowRightIcon />{/if}
      </Button>
    </div>
  {:else}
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
    <div class="my-5">{@render activityTotals()}</div>
    {@render awards()}
  {/if}
  <div class="mt-3 flex flex-wrap gap-2">
    <Button size="sm" variant="secondary" onclick={copyRecap}><CopyIcon /> Copy recap</Button>
    <Button size="sm" variant="outline" href="/g/{group.id}/leaderboard?goal={goal.id}">Leaderboard</Button>
  </div>
</section>

<style>
  .recap-page {
    background: var(--secondary);
    color: var(--secondary-foreground);
  }

  .hero {
    background: var(--highlight);
    color: var(--highlight-foreground);
  }

  .personal-page {
    background: #e1d8ff;
    color: #24144c;
  }

  .title-page {
    background: radial-gradient(ellipse at 100% 0%, #453264, transparent 70%), #251934;
    color: #fbf1ff;
  }

  .title-reveal {
    font-size: clamp(2.75rem, 8vw, 4.5rem);
    font-weight: 650;
    letter-spacing: -0.05em;
    line-height: 1;
    text-wrap: balance;
  }

  .crew-page {
    background: #22233d;
    color: #f8f4ff;
  }

  .crew-award {
    background: #343552;
  }

  .crew-reason {
    color: #d1cce7;
  }

  .summary-page {
    background: #151f2c;
    color: #f5f8fc;
    --border: #435063;
  }

  .summary-name {
    font-size: clamp(1.6rem, 5vw, 2.45rem);
    font-weight: 650;
    letter-spacing: -0.04em;
    line-height: 1.1;
  }

  .summary-meta, .summary-stats dt {
    color: #c2cfdf;
  }

  .summary-stats {
    background: #212e40;
  }

  .summary-stats dt {
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }

  .summary-stats dd {
    font-size: clamp(1.125rem, 3.6vw, 1.55rem);
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }

  .summary-person {
    border-color: #c7ea77;
  }

  @media (prefers-reduced-motion: no-preference) {
    .recap-page {
      animation: rise 340ms cubic-bezier(.2, .7, .3, 1) both;
    }

    .recap-page[data-page='1'], .recap-page[data-page='4'] {
      animation-name: sweep;
    }

    .recap-page[data-page='3'] {
      animation-name: unfold;
    }

    .recap-page.crew-page, .recap-page.summary-page {
      animation-name: settle;
    }

    .recap-page > :is(.display-stat, .title-reveal, .summary-stats) {
      animation: rise 390ms 80ms cubic-bezier(.2, .7, .3, 1) both;
    }

    @keyframes rise {
      from { opacity: 0; transform: translateY(12px); }
    }

    @keyframes sweep {
      from { opacity: 0; transform: translateX(10px); }
    }

    @keyframes unfold {
      from { opacity: 0; transform: scale(.975); }
    }

    @keyframes settle {
      from { opacity: 0; transform: translateY(6px) scale(.99); }
    }
  }

  .display-stat {
    font-size: clamp(3.25rem, 14vw, 5.5rem);
    font-weight: 600;
    letter-spacing: -0.05em;
    line-height: 0.95;
  }

  .hero .display-stat {
    font-size: clamp(4.5rem, 20vw, 6.5rem);
  }
</style>
