<script lang="ts">
  import { QueryClientProvider } from '@tanstack/svelte-query'
  import { ModeWatcher } from 'mode-watcher'
  import { Toaster } from '$lib/components/ui/sonner'
  import { queryClient } from '$lib/queries'
  import { HOLIDAY_FLAIR } from '$lib/holiday/flag'
  import Snowfall from '$lib/holiday/Snowfall.svelte'
  import StringLights from '$lib/holiday/StringLights.svelte'
  import Routes from './Routes.svelte'

  const TOAST_TOP = 'calc(env(safe-area-inset-top) + 0.625rem)'
</script>

<ModeWatcher themeColors={{ light: '#ecebe7', dark: '#121212' }} />
<!-- Lined up with the app header, so a toast reads as part of it. -->
<Toaster position="top-center" offset={{ top: TOAST_TOP }} mobileOffset={{ top: TOAST_TOP }} />
{#if HOLIDAY_FLAIR}<Snowfall /><StringLights />{/if}
<QueryClientProvider client={queryClient}>
  <Routes />
</QueryClientProvider>
