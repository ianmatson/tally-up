<script lang="ts">
  import { tick } from 'svelte'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import { formatOrdinal, formatPercent, memberLabel } from '$lib/format'
  import type { GoalProgress, MemberScore } from '$lib/progress'
  import PillTabs from '../PillTabs.svelte'
  import * as Drawer from '../ui/drawer'
  import DrawerCloseButton from '../DrawerCloseButton.svelte'
  import { tight } from './format'

  let { scores, progress, group, userId }: {
    scores: MemberScore[]; progress: GoalProgress; group: GroupDetail; userId: string
  } = $props()

  const palette = ['var(--foreground)', 'var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s7)']
  const members = $derived(new Map(group.members.map((m) => [m.id, m])))
  const name = (s: MemberScore) => memberLabel(members, s.member.id, userId)
  const amount = (s: MemberScore, id: string) => s.byComponent[id].amount
  const many = $derived(scores.length > 5)
  const worstFirst = $derived(progress.components.toSorted((a,b) => a.fraction - b.fraction))
  const columns = $derived(progress.components.length > 4 ? worstFirst : progress.components)
  let selected = $state('')
  let expanded = $state(false)
  let search = $state('')
  let filter = $state('')
  let picker = $state(false)
  let mode = $state<'share' | 'total'>('share')
  let width = $state(0)
  let headerHeight = $state(0)
  let scroll: HTMLDivElement
  let left = $state(0)
  const focus = $derived(columns.find((c) => c.component.id === selected) ?? worstFirst[0])
  const id = $derived(focus.component.id)
  const others = $derived(scores.filter((s) => s.member.id !== userId))
  const ranked = $derived(others.toSorted((a,b) => amount(b,id) - amount(a,id)))
  const me = $derived(scores.find((s) => s.member.id === userId)!)
  const roster = $derived([me, ...(many ? ranked : others)])
  const top = $derived(roster.slice(0,5))
  const rest = $derived(roster.slice(5))
  const query = $derived(search.trim().toLowerCase())
  const open = $derived(many && (expanded || !!query))
  const visible = $derived(open ? roster.filter((s) => s === me || s.member.name.toLowerCase().includes(query)) : top)
  const avg = $derived(new Map(columns.map(({component}) => [component.id, rest.reduce((sum,s) => sum + amount(s,component.id),0) / Math.max(1,rest.length)])))
  const pace = $derived(focus.component.target * progress.elapsedFraction)
  const scale = $derived(Math.max(focus.total, pace, 1e-9) * 1.03)
  const leader = $derived(ranked[0] && amount(ranked[0], id) > amount(me,id) ? ranked[0] : me)
  const rank = $derived(formatOrdinal(1 + scores.filter((s) => amount(s, id) > amount(me, id) + 1e-9).length))
  const remaining = $derived(rest.reduce((sum, s) => sum + amount(s,id),0))
  const nameWidth = $derived(Math.min(120, Math.max(82, width * .31)))
  const tableWidth = $derived(Math.max(width, nameWidth + columns.length * (columns.length > 4 ? 76 : 52)))
  const finished = $derived(progress.phase === 'finished')
  const paceWord = $derived(finished ? 'target' : 'pace')
  const portion = (value: number) => (focus.total > 0 ? formatPercent(value / focus.total) : '0%')
  const CELL_COMPACT_FROM = 10_000

  function toggle() {
    expanded = !open
    search = ''
    scroll.scrollTop = 0
  }

  async function choose(key: string) {
    selected = key
    picker = false
    filter = ''
    await tick()
    const index = columns.findIndex((c) => c.component.id === key)
    const size = (tableWidth - nameWidth) / columns.length
    if (index * size < scroll.scrollLeft || (index + 1) * size + nameWidth > scroll.scrollLeft + width) {
      scroll.scrollLeft = Math.max(0, index * size - 2)
    }
    scroll.scrollTop = 0
  }
</script>

{#snippet cells(person: MemberScore | null)}
  {#each columns as {component: c} (c.id)}
    {@const value = person ? amount(person, c.id) : avg.get(c.id)!}
    {@const expected = c.target * progress.elapsedFraction / scores.length}
    {@const ratio = expected ? value / expected : 0}
    {@const number = mode === 'total' ? value : ratio * 100}
    <td title="{c.name} · {formatAmount(value, c.unit)}{expected ? ` · ${formatPercent(ratio)} of ${paceWord}` : ''}">
      <span class="cell" class:over={ratio >= 1} class:under={ratio < 1} class:low={ratio < .7} class:hatched={ratio < .7}
        style:--k={Math.min(1, Math.max(0,ratio - 1))}>
        {mode === 'total' ? tight(value, CELL_COMPACT_FROM) : expected ? tight(Math.round(number), CELL_COMPACT_FROM) : '–'}
      </span>
    </td>
  {/each}
{/snippet}

<section class="you-card rise-in" aria-label="Who's carrying what">
  <div class="card-head">
    <h2>Who’s carrying what</h2>
    <PillTabs bind:value={mode} options={[{value:'share',label:'Share'},{value:'total',label:'Totals'}]} label="Values" />
  </div>
  {#if many}
    <label class="find"><input type="search" placeholder="Find a member" aria-label="Find a member" bind:value={search} oninput={() => scroll.scrollTop = 0} /></label>
  {/if}
  <div class="boxwrap" class:more-x={left + width < tableWidth - 1} class:scrolled-x={left > 0}>
    <div class="boxscroll" class:open bind:this={scroll} bind:clientWidth={width} onscroll={() => left = scroll.scrollLeft} data-no-swipe>
      <table class="box" style:width={tableWidth + 'px'} style:--head-h={headerHeight + 'px'}>
        <thead bind:clientHeight={headerHeight}>
          <tr>
            <th class="eyebrow" style:width={nameWidth + 'px'}>{mode === 'share' ? '% of even share' : 'Logged'}</th>
            {#each columns as {component: c} (c.id)}
              <th><button title={c.name} aria-pressed={c.id === id} onclick={() => choose(c.id)}>{c.name}</button></th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each visible as person, i (person.member.id)}
            <tr class:me={person === me}>
              <td title={person.member.name}><span class="dot" style:background={palette[roster.indexOf(person)] ?? 'var(--ring)'}></span>{name(person)}</td>
              {@render cells(person)}
            </tr>
          {/each}
          {#if many && !open}
            <tr class="others">
              <td><button class="others-btn" aria-expanded="false" onclick={toggle} title="Average of the other {rest.length} members"><span class="dot rest"></span>{rest.length} {rest.length === 1 ? "other" : "others"}<ChevronDownIcon class="chev size-3" /></button></td>
              {@render cells(null)}
            </tr>
          {/if}
        </tbody>
        <tfoot><tr>
          <td>Group vs {paceWord}</td>
          {#each columns as {component, aheadBy} (component.id)}
            <td title={formatAmount(aheadBy,component.unit)}><span class:mark={aheadBy >= 0}>{aheadBy >= 0 ? '+' : '−'}{tight(Math.abs(aheadBy), CELL_COMPACT_FROM)}</span></td>
          {/each}
        </tr></tfoot>
      </table>
    </div>
  </div>
  {#if query && visible.length === 1}<p class="empty">No other members match.</p>{/if}
  {#if open}
    <button class="more" aria-expanded="true" onclick={toggle}>
      {query ? `${visible.length} of ${scores.length} members · clear search` : `Show the top ${top.length} of ${scores.length}`}
      {#if !query}<ChevronDownIcon class="chev size-3" />{/if}
    </button>
  {/if}
  <div class="cover">
    <div class="cover-head">
      {#if columns.length > 4}
        <button class="pick min-w-0" aria-haspopup="dialog" aria-label="{focus.component.name}, choose another activity" onclick={() => {filter = ''; picker = true}}>
          <span>{focus.component.name}</span><ChevronDownIcon class="size-3 shrink-0" />
        </button>
      {:else}
        <b class="min-w-0 font-semibold">{focus.component.name}</b>
      {/if}
      <span class="muted tab">{formatAmount(focus.total,focus.component.unit)}</span>
    </div>
    {#if focus.total > 0}
      <p class="cover-sub">
        {name(leader)} {leader === me ? 'have' : 'has'} logged {portion(amount(leader, id))} of it{#if many && leader !== me}{' · '}you’re {rank} of {scores.length}{/if}
      </p>
    {:else}
      <p class="cover-sub">Nobody has logged this yet.</p>
    {/if}
    <div class="cover-bar" style:gap="0">
      {#each top as person, i (person.member.id)}
        {@const value = amount(person,id)}
        <div class="s" style:width={value / scale * 100 + '%'} style:background={palette[i]} title="{name(person)} · {formatAmount(value,focus.component.unit)}">
          {value / scale > .13 ? portion(value) : ''}
        </div>
      {/each}
      {#if remaining}
        <button class="s rest" aria-label="Other members" aria-expanded={open} onclick={toggle} style:width={remaining / scale * 100 + '%'} style:gap="0">
          {#each rest as person}<i style:flex={amount(person,id)} style:box-shadow="inset 1px 0 var(--card)"></i>{/each}
        </button>
      {/if}
      <div class="pace" style:left={pace / scale * 100 + '%'}></div>
    </div>
    <div class="cover-foot"><span class="tab" style:left={Math.min(83,Math.max(17,pace/scale*100))+'%'}>{paceWord} {formatAmount(pace, focus.component.unit)}</span></div>
    {#if many}
      <button class="more key" aria-expanded={open} onclick={toggle}>
        <span><i class="dot bg-foreground"></i>You<b>{portion(amount(me, id))}</b></span>
        <span><i class="dot top"></i>Top {top.length - 1}<b>{portion(top.slice(1).reduce((sum, s) => sum + amount(s, id), 0))}</b></span>
        <span><i class="dot rest"></i>{rest.length} {rest.length === 1 ? "other" : "others"}<b>{portion(remaining)}</b></span>
        <ChevronDownIcon class="chev size-3" />
      </button>
    {/if}
  </div>
</section>

<Drawer.Root bind:open={picker}>
  <Drawer.Content>
    <Drawer.Header class="relative">
      <Drawer.Title>Activities</Drawer.Title>
      <Drawer.Description>Group vs {paceWord}, furthest behind first</Drawer.Description>
      <DrawerCloseButton />
    </Drawer.Header>
    <div class="mx-auto flex min-h-0 w-full max-w-md flex-col gap-3 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {#if columns.length > 8}
        <input type="search" aria-label="Find an activity" placeholder="Find an activity" bind:value={filter} class="rounded-full bg-accent px-4 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-foreground" />
      {/if}
      <div class="overflow-y-auto">
        {#each columns.filter(({ component }) => component.name.toLowerCase().includes(filter.trim().toLowerCase())) as { component: c, total, aheadBy } (c.id)}
          {@const groupPace = c.target * progress.elapsedFraction}
          <button class="flex w-full items-center justify-between gap-3 border-t py-3 text-left" aria-pressed={c.id === id} onclick={() => choose(c.id)}>
            <span class="min-w-0">
              <span class={['block wrap-anywhere', c.id === id ? 'font-bold' : 'font-medium']}>{c.name}</span>
              <span class="block text-xs text-muted-foreground tabular">
                {groupPace ? `Group at ${formatPercent(total / groupPace)} of ${paceWord} · you ${formatPercent((amount(me, c.id) * scores.length) / groupPace)} of your share` : formatAmount(total, c.unit)}
              </span>
            </span>
            <span class={['shrink-0 text-sm tabular', aheadBy >= 0 && 'rounded-md bg-highlight px-1.5 font-semibold text-highlight-foreground']}>
              {aheadBy >= 0 ? '+' : '−'}{tight(Math.abs(aheadBy), CELL_COMPACT_FROM)}
            </span>
          </button>
        {:else}
          <p class="py-6 text-center text-sm text-muted-foreground">No activity matches “{filter.trim()}”</p>
        {/each}
      </div>
    </div>
  </Drawer.Content>
</Drawer.Root>
