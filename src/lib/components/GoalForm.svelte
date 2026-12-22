<script lang="ts">
  import { formatAmount, unitFor } from '$shared/units'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import GripVerticalIcon from '@lucide/svelte/icons/grip-vertical'
  import PlusIcon from '@lucide/svelte/icons/plus'
  import ScaleIcon from '@lucide/svelte/icons/scale'
  import Trash2Icon from '@lucide/svelte/icons/trash-2'
  import { tick, untrack } from 'svelte'
  import { flip } from 'svelte/animate'
  import type { ComponentPeriod, GoalDetail, GoalInput } from '$shared/api'
  import { addDays, isIsoDate } from '$shared/dates'
  import { type GoalTemplate, templateDates } from '$shared/goal-template'
  import { LIMITS } from '$shared/limits'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { formatShare } from '$lib/format'
  import { expand, MOVE_MS, prefersReducedMotion } from '$lib/motion'
  import { formatRatio, ratesFromWeights, relativeRates, sharesFromRates } from '$shared/relative-weights'
  import { cn } from '$lib/utils'

  const DEFAULT_GOAL_DAYS = 30
  const PERIOD_OPTIONS: { value: ComponentPeriod; label: string }[] = [
    { value: 'day', label: 'Daily' },
    { value: 'week', label: 'Weekly' },
    { value: 'month', label: 'Monthly' },
  ]

  let { initial, template = null, today, submitLabel, pending, onSubmit }: {
    initial: GoalDetail | null
    /** Fills in a new goal, all of it still editable. */
    template?: GoalTemplate | null
    today: string
    submitLabel: string
    pending: boolean
    onSubmit: (input: GoalInput) => void
  } = $props()

  /** `ref` and `ratio` say "1 unit of this = ratio units of ref". The first row is the anchor, with no ref. */
  type Row = { key: string; id?: string; name: string; unit: string; target: string; ref: string | null; ratio: string; period: ComponentPeriod }

  const blankRow = (ref: string | null): Row => ({ key: crypto.randomUUID(), name: '', unit: 'reps', target: '', ref, ratio: '', period: 'day' })

  function templateRows({ activities }: GoalTemplate): Row[] {
    const rates = ratesFromWeights(activities.map(({ target, share }) => ({ target, weight: share })))
    const keys = activities.map(() => crypto.randomUUID())
    return activities.map(({ name, unit, target, period }, i) => ({
      key: keys[i],
      name,
      unit,
      target: String(target),
      ref: i === 0 ? null : keys[0],
      ratio: i === 0 ? '' : formatRatio(rates[i] / rates[0]),
      period,
    }))
  }

  function initialRows(): Row[] {
    if (!initial) return template ? templateRows(template) : [blankRow(null)]
    const rates = ratesFromWeights(initial.components)
    const position = new Map(initial.components.map((c, i) => [c.id, i]))
    return initial.components.map((c, i) => {
      // Use the saved comparison when it points above this row; older goals only have weights, so compare with the first.
      const saved = c.relativeTo !== null && c.ratio !== null && (position.get(c.relativeTo) ?? i) < i
      return {
        key: c.id,
        id: c.id,
        name: c.name,
        unit: c.unit,
        target: String(c.target),
        ref: i === 0 ? null : saved ? c.relativeTo : initial.components[0].id,
        ratio: i === 0 ? '' : formatRatio(saved ? c.ratio! : rates[i] / rates[0]),
        period: c.period,
      }
    })
  }

  const dates = untrack(() => initial ?? (template ? templateDates(template, today) : { startDate: today, endDate: addDays(today, DEFAULT_GOAL_DAYS - 1) }))
  const defaults = untrack(() => ({
    name: initial?.name ?? template?.name ?? '',
    startDate: dates.startDate,
    endDate: dates.endDate,
    rows: initialRows(),
  }))

  let name = $state(defaults.name)
  let startDate = $state(defaults.startDate)
  let endDate = $state(defaults.endDate)
  let rows = $state(defaults.rows)
  let removedComponentIds = $state<string[]>([])
  const currentRates = () => relativeRates(rows.map((row) => ({ key: row.key, ref: row.ref, ratio: Number(row.ratio) })))
  const rates = $derived(currentRates())
  const shares = $derived(sharesFromRates(rows.map((row) => ({ key: row.key, target: Number(row.target) })), rates))
  const ratioBetween = (rateMap: Map<string, number>, key: string, ref: string) => formatRatio(rateMap.get(key)! / rateMap.get(ref)!)

  /**
   * After rows move or go away, point every row whose comparison is no longer above it at the first row instead.
   * `before` holds the rates from before the change, so every activity keeps its worth.
   */
  function relink(before: Map<string, number>) {
    const [anchor, ...rest] = rows
    anchor.ref = null
    anchor.ratio = ''
    rest.forEach((row, i) => {
      if (row.ref && rows.slice(0, i + 1).some((above) => above.key === row.ref)) return
      row.ref = anchor.key
      row.ratio = ratioBetween(before, row.key, anchor.key)
    })
  }

  let openKey = $state<string | null>(untrack(() => (initial || template ? null : defaults.rows[0].key)))

  function problem(row: Row): { field: string; message: string } | null {
    if (!row.name.trim()) return { field: 'name', message: 'Add a name' }
    if (!(Number(row.target) > 0)) return { field: 'target', message: 'Target must be more than 0' }
    if (!row.unit.trim()) return { field: 'unit', message: 'Add a unit' }
    if (row.ref !== null && !(Number(row.ratio) > 0)) return { field: 'ratio', message: 'Set what it is worth' }
    return null
  }
  const isComplete = (row: Row) => problem(row) === null
  const shareLabel = (row: Row) => {
    const share = shares.get(row.key)
    return share !== undefined && Number.isFinite(share) ? formatShare(share) : '–'
  }
  const summary = (row: Row) =>
    problem(row)?.message ??
    `${formatAmount(Number(row.target), row.unit.trim())} · ${shareLabel(row)} · ${PERIOD_OPTIONS.find((o) => o.value === row.period)!.label}`

  async function openField(row: Row, field: string) {
    openKey = row.key
    await tick()
    const input = document.getElementById(`${field}-${row.key}`)
    input?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    input?.focus({ preventScroll: true })
  }

  function addRow() {
    const row = blankRow(rows[0].key)
    rows.push(row)
    openField(row, 'name')
  }

  function removeRow(index: number) {
    const before = currentRates()
    const [row] = rows.splice(index, 1)
    if (row.id) removedComponentIds.push(row.id)
    relink(before)
  }

  function setRef(row: Row, ref: string) {
    const before = currentRates()
    row.ref = ref
    if (row.ratio) row.ratio = ratioBetween(before, row.key, ref)
  }

  /** Equal shares mean equal rate × target, so each ratio is the inverse ratio of the targets. */
  function splitEvenly() {
    const targets = new Map(rows.map((row) => [row.key, Number(row.target)]))
    for (const row of rows) {
      if (row.ref === null) continue
      const ratio = targets.get(row.ref)! / targets.get(row.key)!
      if (Number.isFinite(ratio) && ratio > 0) row.ratio = formatRatio(ratio)
    }
  }

  let list: HTMLElement
  let dragKey = $state<string | null>(null)
  let dragOffset = $state(0)
  let dragOrigin = 0
  let dragPointer = -1

  function moveRow(from: number, to: number) {
    const before = currentRates()
    const [row] = rows.splice(from, 1)
    rows.splice(to, 0, row)
    relink(before)
  }

  function startDrag(event: PointerEvent & { currentTarget: HTMLElement }, row: Row) {
    if (dragKey) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragPointer = event.pointerId
    dragKey = row.key
    dragOrigin = event.clientY
    dragOffset = 0
  }

  function drag(event: PointerEvent) {
    if (!dragKey || event.pointerId !== dragPointer) return
    const index = rows.findIndex((row) => row.key === dragKey)
    const elements = [...list.querySelectorAll<HTMLElement>('[data-row]')]
    const [previous, current, next] = [elements[index - 1], elements[index], elements[index + 1]]
    const offset = event.clientY - dragOrigin
    const down = next ? next.offsetTop + next.offsetHeight - (current.offsetTop + current.offsetHeight) : 0
    const up = previous ? current.offsetTop - previous.offsetTop : 0
    if (next && offset > down / 2) {
      dragOrigin += down
      moveRow(index, index + 1)
    } else if (previous && offset < -up / 2) {
      dragOrigin -= up
      moveRow(index, index - 1)
    } else {
      const [first, last] = [elements[0], elements.at(-1)!]
      const highest = first.offsetTop - current.offsetTop
      const lowest = last.offsetTop + last.offsetHeight - (current.offsetTop + current.offsetHeight)
      dragOffset = Math.min(lowest, Math.max(highest, offset))
      return
    }
    dragOffset = event.clientY - dragOrigin
  }

  function endDrag(event: PointerEvent) {
    if (event.pointerId !== dragPointer) return
    dragPointer = -1
    dragKey = null
    dragOffset = 0
  }

  async function nudge(event: KeyboardEvent, index: number) {
    const to = index + (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0)
    if (to === index || to < 0 || to >= rows.length) return
    event.preventDefault()
    const key = rows[index].key
    moveRow(index, to)
    await tick()
    list.querySelector<HTMLElement>(`[data-handle="${key}"]`)?.focus()
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    const incomplete = rows.find((row) => !isComplete(row))
    if (incomplete) {
      openField(incomplete, problem(incomplete)!.field)
      return
    }
    onSubmit({
      name: name.trim(),
      startDate,
      endDate,
      components: rows.map((row) => ({
        id: row.id,
        name: row.name.trim(),
        unit: row.unit.trim(),
        target: Number(row.target),
        relativeTo: row.ref === null ? null : rows.findIndex((other) => other.key === row.ref),
        ratio: row.ref === null ? null : Number(row.ratio),
        period: row.period,
      })),
      removedComponentIds: [...removedComponentIds],
    })
  }
</script>

<form class="flex flex-col gap-6" onsubmit={submit}>
  <div class="flex flex-col gap-2">
    <Label for="goal-name">Goal name</Label>
    <Input id="goal-name" placeholder="December challenge" maxlength={LIMITS.name} bind:value={name} required />
  </div>

  <div class="grid grid-cols-2 gap-3">
    <div class="flex min-w-0 flex-col gap-2">
      <Label for="goal-start">Starts</Label>
      <Input id="goal-start" type="date" bind:value={startDate} required />
    </div>
    <div class="flex min-w-0 flex-col gap-2">
      <Label for="goal-end">Ends</Label>
      <Input id="goal-end" type="date" min={startDate} max={isIsoDate(startDate) ? addDays(startDate, LIMITS.goalDays - 1) : undefined} bind:value={endDate} required />
    </div>
  </div>

  <div class="flex flex-col gap-3">
    <div class="flex min-h-8 items-center justify-between gap-2">
      <h3 class="text-sm font-medium">Activities</h3>
      {#if rows.length > 1}
        <Button variant="outline" size="sm" onclick={splitEvenly}>
          <ScaleIcon />
          Split evenly
        </Button>
      {/if}
    </div>
    <p class="-mt-2 text-xs text-muted-foreground">
      {rows.length > 1 ? 'Set what each activity is worth next to one above it. Drag to reorder.' : 'Add more activities to weigh them against each other.'}
    </p>

    <p id="reorder-help" class="sr-only">Drag, or press the up and down arrow keys, to move this activity.</p>
    <div class="flex flex-col gap-3" bind:this={list}>
      {#each rows as row, index (row.key)}
        {@const isOpen = openKey === row.key}
        <div
          data-row
          class={cn('relative flex flex-col gap-3 rounded-[16px] bg-secondary/60 p-3', dragKey === row.key ? 'z-10 bg-secondary shadow-[0_12px_32px_rgb(0_0_0/0.18)]' : 'transition-transform duration-200')}
          style:transform={dragKey === row.key ? `translateY(${dragOffset}px)` : null}
          animate:flip={{ duration: dragKey === row.key || prefersReducedMotion() ? 0 : MOVE_MS }}
        >
          <div class="flex items-center gap-2">
            {#if rows.length > 1}
              <button
                type="button"
                data-handle={row.key}
                class="-ml-1 grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing"
                aria-label="Reorder {row.name.trim() || 'activity'}"
                aria-describedby="reorder-help"
                onpointerdown={(event) => startDrag(event, row)}
                onpointermove={drag}
                onpointerup={endDrag}
                onpointercancel={endDrag}
              onlostpointercapture={endDrag}
                onkeydown={(event) => nudge(event, index)}
              >
                <GripVerticalIcon class="size-4" />
              </button>
            {/if}
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-2 rounded-xl py-1 pl-1 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-expanded={isOpen}
              onclick={() => (openKey = isOpen ? null : row.key)}
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">{row.name.trim() || 'New activity'}</span>
                <span class={cn('block truncate text-xs', isComplete(row) ? 'text-muted-foreground' : 'text-destructive')}>{summary(row)}</span>
              </span>
              <ChevronDownIcon class={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', isOpen && 'rotate-180')} />
            </button>
          </div>
          {#if isOpen}
            <div class="flex flex-col gap-3" transition:expand>
              <div class="flex items-center gap-2">
                <Input id="name-{row.key}" aria-label="Activity name" placeholder="Pushups" maxlength={LIMITS.name} bind:value={row.name} required />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove activity"
                  disabled={rows.length === 1}
                  onclick={() => removeRow(index)}
                >
                  <Trash2Icon />
                </Button>
              </div>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div class="flex flex-col gap-1">
                  <Label class="text-xs text-muted-foreground" for="target-{row.key}">Target</Label>
                  <Input
                    id="target-{row.key}"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    step="any"
                    value={row.target}
                    oninput={(e) => (row.target = e.currentTarget.value)}
                    required
                  />
                </div>
                <div class="flex flex-col gap-1">
                  <Label class="text-xs text-muted-foreground" for="unit-{row.key}">Unit</Label>
                  <Input id="unit-{row.key}" maxlength={LIMITS.unit} bind:value={row.unit} required />
                </div>
                <div class="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <Label class="text-xs text-muted-foreground" for="period-{row.key}">Personal goal</Label>
                  <select
                    id="period-{row.key}"
                    class="h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
                    bind:value={row.period}
                  >
                    {#each PERIOD_OPTIONS as option (option.value)}
                      <option value={option.value}>{option.label}</option>
                    {/each}
                  </select>
                </div>
              </div>
              {#if row.ref !== null}
                {@const amount = Number(row.ratio) || 2}
                <div class="flex flex-col gap-1">
                  <Label class="text-xs text-muted-foreground" for="ratio-{row.key}">Worth</Label>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="shrink-0 text-sm text-muted-foreground">{formatAmount(1, row.unit.trim() || 'unit')} =</span>
                    <Input
                      id="ratio-{row.key}"
                      class="w-24 flex-1 sm:flex-none"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      step="any"
                      value={row.ratio}
                      oninput={(e) => (row.ratio = e.currentTarget.value)}
                      required
                    />
                    <select
                      aria-label="Compared with"
                      class="h-11 min-w-0 basis-full rounded-xl border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-1 sm:basis-0 md:text-sm dark:bg-input/30"
                      value={row.ref}
                      onchange={(e) => setRef(row, e.currentTarget.value)}
                    >
                      {#each rows.slice(0, index) as other (other.key)}
                        <option value={other.key}>{unitFor(other.unit.trim() || 'unit', amount)} of {other.name.trim() || 'New activity'}</option>
                      {/each}
                    </select>
                  </div>
                </div>
              {:else if rows.length > 1}
                <p class="text-xs text-muted-foreground">The other activities are compared with this one, directly or through each other.</p>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>

    {#if rows.length < LIMITS.components}
      <Button variant="outline" onclick={addRow}>
        <PlusIcon />
        Add activity
      </Button>
    {/if}
  </div>

  {#if removedComponentIds.length}
    <p class="text-xs text-destructive">Saving deletes everything logged against the removed {removedComponentIds.length === 1 ? 'activity' : 'activities'}.</p>
  {/if}

  <Button type="submit" size="lg" class="h-12" disabled={pending}>{pending ? 'Saving…' : submitLabel}</Button>
</form>
