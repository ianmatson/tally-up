<script lang="ts">
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import type { GroupDetail } from '$shared/api'
  import { formatAmount } from '$shared/units'
  import { formatPercent, memberLabel } from '$lib/format'
  import { memberColors } from '$lib/member-colors'
  import { expand, resize } from '$lib/motion'
  import type { GoalProgress, MemberScore } from '$lib/progress'
  import { cn } from '$lib/utils'

  let { scores, progress, group, userId, viewerId = userId }: {
    scores: MemberScore[]; progress: GoalProgress; group: GroupDetail
    /** The member the table leads with. */
    userId: string
    /** Who is looking, which decides the row labelled "You". */
    viewerId?: string
  } = $props()

  /** The lead member plus this many others are listed before the rest fold into one average row. */
  const TOP_OTHERS = 4
  const SCROLL_FROM = 5
  const NAME_WIDTH = 104
  const COLUMN_WIDTH = 76
  const LOW = 0.5
  const MAX_SHOWN = 9.99

  let expanded = $state(false)
  let search = $state('')
  let width = $state(0)
  let left = $state(0)
  let table = $state<HTMLElement>()

  const finished = $derived(progress.phase === 'finished')
  const members = $derived(new Map(group.members.map((m) => [m.id, m])))
  const colors = $derived(memberColors(group.members, scores))
  const scrolls = $derived(progress.components.length >= SCROLL_FROM)
  // With more activities than fit, the ones the group is furthest behind on come first.
  const columns = $derived(scrolls ? progress.components.toSorted((a, b) => a.fraction - b.fraction) : progress.components)
  const tableWidth = $derived(scrolls ? NAME_WIDTH + columns.length * COLUMN_WIDTH : 0)

  const me = $derived(scores.find((s) => s.member.id === userId)!)
  const others = $derived(scores.filter((s) => s !== me))
  const many = $derived(others.length > TOP_OTHERS + 1)
  const ranked = $derived(many ? others.toSorted((a, b) => b.contribution - a.contribution) : others)
  const rest = $derived(many ? ranked.slice(TOP_OTHERS) : [])
  const query = $derived(search.trim().toLowerCase())
  const visible = $derived(
    !many ? [me, ...ranked]
      : !expanded ? [me, ...ranked.slice(0, TOP_OTHERS)]
      : [me, ...ranked.filter((s) => s.member.name.toLowerCase().includes(query))],
  )

  /** What an even split of the pace so far asks of one member. */
  const evenShare = (target: number) => (target * progress.elapsedFraction) / scores.length
  const ratio = (value: number, expected: number) => (expected > 0 ? value / expected : null)
  const shown = (r: number | null) => (r === null ? '–' : r > MAX_SHOWN ? '999%+' : formatPercent(r))

  function toggle() {
    resize(table, () => {
      expanded = !expanded
      search = ''
    })
  }
</script>

{#snippet cell(r: number | null, title: string, plain = false)}
  <td class="p-0.5" {title}>
    <span
      class={cn(
        'tabular block rounded-lg py-1.5 text-center text-[0.8rem]',
        r === null ? 'text-muted-foreground'
          : r >= 1 ? 'bg-highlight font-semibold text-highlight-foreground'
          : plain ? 'font-medium'
          : r < LOW ? 'text-muted-foreground ring-1 ring-hatch ring-inset'
          : 'bg-secondary',
      )}
    >{shown(r)}</span>
  </td>
{/snippet}

{#snippet nameCell(label: string, color: string | null, title: string)}
  <th scope="row" class="sticky left-0 z-10 bg-card py-0.5 pr-2 text-left font-normal" {title}>
    <span class="flex items-center gap-2">
      {#if color}<span class="size-2 shrink-0 rounded-full" style:background={color}></span>{/if}
      <span class="min-w-0 truncate">{label}</span>
    </span>
  </th>
{/snippet}

<section class="rise-in rounded-card bg-card p-4 sm:p-5" aria-labelledby="breakdown-heading">
  <h2 id="breakdown-heading" class="font-semibold tracking-tight">Who’s carrying what</h2>
  <p class="mt-1 text-xs text-muted-foreground">
    {finished ? 'How much of an even share of each target everyone logged.' : 'How much of an even share everyone has logged so far. 100% is right on pace.'}
  </p>

  {#if many && expanded}
    <div class="pt-3" transition:expand>
      <input
        type="search" placeholder="Find a member" aria-label="Find a member" bind:value={search}
        class="w-full rounded-full bg-secondary px-4 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      />
    </div>
  {/if}

  <div class="relative mt-3" bind:this={table}>
    <div
      class={cn('overflow-x-auto overscroll-x-contain', expanded && 'max-h-96 overflow-y-auto')}
      bind:clientWidth={width}
      onscroll={(event) => (left = event.currentTarget.scrollLeft)}
      data-no-swipe
    >
      <table class="w-full table-fixed border-separate border-spacing-0 text-sm" style:min-width={tableWidth ? `${tableWidth}px` : undefined}>
        <thead>
          <tr>
            <th class="sticky top-0 left-0 z-20 bg-card" style:width="{NAME_WIDTH}px"><span class="sr-only">Member</span></th>
            {#each columns as { component: c } (c.id)}
              <th scope="col" class="sticky top-0 z-10 bg-card px-1 pb-1.5 align-bottom text-xs font-medium text-muted-foreground" title={c.name}>
                <span class="line-clamp-2 wrap-anywhere">{c.name}</span>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each visible as person (person.member.id)}
            <tr class={cn(person === me && 'font-semibold')}>
              {@render nameCell(memberLabel(members, person.member.id, viewerId), colors.get(person.member.id) ?? null, person.member.name)}
              {#each columns as { component: c } (c.id)}
                {@const amount = person.byComponent[c.id].amount}
                {@render cell(ratio(amount, evenShare(c.target)), `${c.name} · ${formatAmount(amount, c.unit)}`)}
              {/each}
            </tr>
          {/each}
          {#if rest.length && !expanded}
            <tr class="text-muted-foreground">
              {@render nameCell(`${rest.length} others`, 'var(--series-other)', `Average of the other ${rest.length} members`)}
              {#each columns as { component: c } (c.id)}
                {@const average = rest.reduce((sum, s) => sum + s.byComponent[c.id].amount, 0) / rest.length}
                {@render cell(ratio(average, evenShare(c.target)), `${c.name} · ${formatAmount(average, c.unit)} on average`)}
              {/each}
            </tr>
          {/if}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="sticky bottom-0 left-0 z-20 border-t bg-card py-2 pr-2 text-left text-xs font-medium text-muted-foreground">Whole group</th>
            {#each columns as { component: c, total } (c.id)}
              <td class="sticky bottom-0 z-10 border-t bg-card px-0.5 py-2" title="{c.name} · {formatAmount(total, c.unit)} of {formatAmount(c.target, c.unit)}">
                <span class={cn('tabular block text-center text-[0.8rem] font-medium', total >= c.target * progress.elapsedFraction && 'text-foreground')}>
                  {shown(ratio(total, c.target * progress.elapsedFraction))}
                </span>
              </td>
            {/each}
          </tr>
        </tfoot>
      </table>
    </div>
    {#if tableWidth > width && left + width < tableWidth - 1}
      <div class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-card to-transparent"></div>
    {/if}
  </div>

  {#if expanded && query && visible.length === 1}
    <p class="pt-3 text-center text-xs text-muted-foreground">No other members match “{search.trim()}”.</p>
  {/if}
  {#if many}
    <button
      type="button"
      class="-mx-2 mt-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-xl px-2 py-2 text-sm font-medium transition-colors hover:bg-accent"
      aria-expanded={expanded}
      onclick={toggle}
    >
      <span>{expanded ? `Show the top ${TOP_OTHERS + 1}` : `Show all ${scores.length} members`}</span>
      <ChevronDownIcon class={cn('size-4 text-muted-foreground transition-transform duration-200', expanded && 'rotate-180')} />
    </button>
  {/if}
</section>
