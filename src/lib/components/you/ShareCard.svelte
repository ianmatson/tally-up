<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GoalDetail, GroupDetail } from '$shared/api'
  import { formatAmount, unitFor } from '$shared/units'
  import { formatDays, formatPercent, formatShare, roundDays } from '$lib/format'
  import { goalShares, periodsSpanGoal, personalGoals, sharedPeriodLabel, type PersonalScope } from '$lib/personal-goals'
  import type { GoalProgress } from '$lib/progress'
  import { PRIORITIZE_FROM, prioritize, score } from '$lib/scorecard'
  import PillTabs from '../PillTabs.svelte'
  import { tight } from './format'

  let { group, goal, userId, progress, now, month }: {
    group: GroupDetail; goal: GoalDetail; userId: string; progress: GoalProgress; now: Date; month: boolean
  } = $props()

  const SHOWN = 5
  const DENSE_FROM = 11
  const LABEL_CHAR_WIDTH = 6
  const LABEL_PERCENT_WIDTH = 40

  let scope = $state<PersonalScope>('period')
  let all = $state(false)
  let focus = $state('')
  let width = $state(0)

  const finished = $derived(progress.phase === 'finished')
  const whole = $derived(goalShares(group, goal, userId, now))
  const current = $derived(finished ? [] : personalGoals(group, goal, userId, now))
  // One view is enough once the goal is over, the group is done, or the current period is the whole goal.
  const tabs = $derived(current.length > 0 && !periodsSpanGoal(goal, progress.today))
  const overall = $derived(!tabs || scope === 'goal')
  const period = $derived(sharedPeriodLabel(current.map((row) => row.component)))
  const options = $derived<{ value: PersonalScope; label: string }[]>([
    { value: 'period', label: period ? period[0].toUpperCase() + period.slice(1) : 'Current' },
    { value: 'goal', label: month ? 'Month' : 'Goal' },
  ])
  const rows = $derived(overall ? whole : current)
  const many = $derived(rows.length >= PRIORITIZE_FROM)
  const sorted = $derived(prioritize(rows, overall))
  const selected = $derived(rows.find((r) => r.component.id === focus) ?? sorted[0])
  const totalWeight = $derived(rows.reduce((sum, r) => sum + r.component.weight, 0))
  const compact = $derived(many || rows.some(({ component: c }) => (width * c.weight) / totalWeight < c.name.length * LABEL_CHAR_WIDTH + LABEL_PERCENT_WIDTH))
  const visible = $derived.by(() => {
    if (all || rows.length <= SHOWN) return sorted
    const first = sorted.slice(0, SHOWN)
    if (!first.includes(selected)) first.push(selected)
    return first
  })
  const todo = $derived(rows.filter((r) => !r.done).length)
  const perDay = $derived(overall && !finished && progress.daysLeft > 0)
  const delta = $derived((score(whole) - progress.elapsedFraction) * progress.totalDays)
  const caption = $derived(
    finished ? 'of your share, final'
      : overall ? `of your ${month ? 'month' : 'goal'} done`
      : period ? `of ${period} done` : 'of current targets done',
  )

  function nearest(event: PointerEvent) {
    if (!compact || (event.type === 'pointermove' && !event.buttons)) return
    let best = 0
    let gap = Infinity
    Array.from((event.currentTarget as HTMLElement).children).forEach((segment, i) => {
      const box = segment.getBoundingClientRect()
      const distance = Math.max(box.left - event.clientX, event.clientX - box.right, 0)
      if (distance < gap) [gap, best] = [distance, i]
    })
    focus = rows[best].component.id
  }

  function step(event: KeyboardEvent) {
    const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!move) return
    const next = rows[rows.indexOf(selected) + move]
    event.preventDefault()
    if (next) focus = next.component.id
  }
</script>

<section class="you-card rise-in" aria-label="Your share">
  <div class="card-head">
    <h2>Your share</h2>
    {#if tabs}<PillTabs {options} bind:value={scope} label="Progress period" />{/if}
  </div>
  <div class="hero">
    <div>
      <div class="big tab">{Math.floor(score(rows) * 100 + 1e-6)}<small>%</small></div>
      <div class="cap">{caption}</div>
    </div>
    {#if !finished}
      <span class="chip tab" class:good={delta >= -0.05} title="Your pace over the whole goal">
        {roundDays(delta) ? `${formatDays(Math.abs(delta))} ${delta > 0 ? 'ahead' : 'behind'}` : 'On pace'}
      </span>
    {:else if todo === 0}
      <span class="chip good">Share complete</span>
    {/if}
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="wbar" class:compact class:dense={rows.length >= DENSE_FROM} bind:clientWidth={width} data-no-swipe={compact || undefined}
    role={compact ? 'slider' : 'presentation'} tabindex={compact ? 0 : undefined} aria-label={compact ? 'Activity' : undefined}
    aria-valuemin={compact ? 1 : undefined} aria-valuemax={compact ? rows.length : undefined} aria-valuenow={compact ? rows.indexOf(selected) + 1 : undefined}
    aria-valuetext={compact ? `${selected.component.name}, ${formatShare(selected.component.weight / totalWeight)} of your score` : undefined}
    onpointerdown={nearest} onpointermove={nearest} onkeydown={compact ? step : undefined}
  >
    {#each rows as row (row.component.id)}
      <div class="wseg" class:on={row === selected} style:flex={row.component.weight / totalWeight}>
        <div class="wtrack">
          <div class="wfill" class:full={row.done} style:width="{Math.min(100, (row.logged / row.target) * 100)}%"></div>
          {#if overall && !finished}<div class="wtick" style:left="calc({progress.elapsedFraction * 100}% - 1px)"></div>{/if}
        </div>
        <div class="wlabel"><b>{row.component.name}</b><span class="muted tab">{formatPercent(row.component.weight / totalWeight)}</span></div>
      </div>
    {/each}
  </div>
  {#if compact}
    <div class="wread" aria-live="polite">
      <span><b>{selected.component.name}</b> <span class="muted">· {formatShare(selected.component.weight / totalWeight)} of your score</span></span>
      <span class="tab">{tight(selected.logged)} <span class="muted">/ {formatAmount(selected.target, selected.component.unit)}</span></span>
    </div>
  {/if}
  <div class="-mx-2 overflow-x-auto px-2" data-no-swipe>
    <table class="score tab" class:month={perDay} class:sel={compact}>
      <thead>
        <tr class="eyebrow">
          <th>{many ? `${todo} to do` : ''}</th>
          <th>Done</th><th class="c-goal">{overall ? 'Share' : 'Target'}</th><th>Left</th>
          {#if perDay}<th>Per day</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each visible as row (row.component.id)}
          {@const c = row.component}
          <tr class:on={selected === row}>
            <td>
              <button class="rname" title={c.name} tabindex={compact ? 0 : -1} onclick={() => (focus = c.id)}>{c.name}</button>
              {#if !overall && !period}<span class="text-xs muted">{row.period}</span>{/if}
            </td>
            <td>{tight(row.logged)}</td>
            <td class="muted c-goal">{tight(row.target)}<span class="u">{unitFor(c.unit, row.target)}</span></td>
            <td class="left">
              {#if row.done}<span class="mark">Done</span>{:else}{tight(row.remaining)}<span class="u">{unitFor(c.unit, row.remaining)}</span>{/if}
            </td>
            {#if perDay}<td>{row.done ? '–' : tight(Math.ceil((row.remaining / progress.daysLeft) * 10) / 10)}</td>{/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if rows.length > SHOWN}
    <button class="more" aria-expanded={all} onclick={() => (all = !all)}>
      {all ? `Show the top ${SHOWN}` : `Show all ${rows.length}${rows.length - todo ? ` · ${rows.length - todo} done` : ''}`}
      <ChevronDownIcon class="chev size-3" />
    </button>
  {/if}
  {#if !finished && !current.length}
    <p class="note">The group has reached every target. This is your share of the whole goal.</p>
  {/if}
</section>
