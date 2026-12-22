<script lang="ts" generics="T extends string">
  import * as Select from '$lib/components/ui/select'
  import { cn } from '$lib/utils'

  let { value = $bindable(), options, label, size = 'md', portalTo }: {
    value: T
    options: { value: T; label: string }[]
    label: string
    size?: 'sm' | 'md'
    portalTo?: Element
  } = $props()

  const selected = $derived(options.find((o) => o.value === value)?.label)
</script>

<Select.Root type="single" bind:value={() => value, (next) => (value = next as T)}>
  <Select.Trigger
    aria-label="{label}: {selected}"
    size={size === 'sm' ? 'sm' : 'default'}
    class={cn('press max-w-44 transition-[color,background-color,scale] min-w-0 rounded-full border-0 bg-secondary font-medium shadow-none hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] dark:bg-secondary dark:hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]', size === 'sm' ? 'px-3 text-xs' : 'px-3.5')}
  >
    <span class="truncate">{selected}</span>
  </Select.Trigger>
  <Select.Content align="end" class="rounded-2xl" portalProps={{ to: portalTo }}>
    {#each options as option (option.value)}
      <Select.Item value={option.value} label={option.label} class="rounded-xl">{option.label}</Select.Item>
    {/each}
  </Select.Content>
</Select.Root>
