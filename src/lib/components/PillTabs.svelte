<script lang="ts" generics="T extends string">
  import { cn } from '$lib/utils'

  let { value = $bindable(), options, label, size = 'sm' }: {
    value: T
    options: { value: T; label: string }[]
    label: string
    size?: 'sm' | 'md'
  } = $props()

  const buttons = $state<HTMLElement[]>([])
  let width = $state(0)
  const active = $derived(buttons[options.findIndex((o) => o.value === value)])
  // Reading `width` re-measures when the labels or the font change the control's size.
  const thumb = $derived(active && width ? { left: active.offsetLeft, width: active.offsetWidth } : null)
</script>

<div class="relative inline-flex shrink-0 gap-0.5 rounded-full bg-secondary p-0.5" role="group" aria-label={label} bind:offsetWidth={width}>
  {#if thumb}
    <span
      class="absolute inset-y-0.5 left-0 rounded-full bg-primary shadow-sm transition-[transform,width] duration-300 ease-out-quint"
      style="width: {thumb.width}px; transform: translateX({thumb.left}px)"
      aria-hidden="true"
    ></span>
  {/if}
  {#each options as option, i (option.value)}
    <button
      bind:this={buttons[i]}
      type="button"
      aria-pressed={value === option.value}
      class={cn(
        'relative shrink-0 rounded-full font-medium whitespace-nowrap transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm',
        value === option.value ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
      )}
      onclick={() => (value = option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>
