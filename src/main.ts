import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { watchForUpdates } from '$lib/app-update'
import { registerServiceWorker } from '$lib/push'
import { queryClient } from '$lib/queries'
import { navigate, setFullLoadCheck } from '$lib/router.svelte'

registerServiceWorker(navigate)
setFullLoadCheck(watchForUpdates(() => queryClient.isMutating() > 0))

mount(App, { target: document.getElementById('app')! })

const startup = window as Window & { tallyRecoverStartup?: EventListener }
if (startup.tallyRecoverStartup) removeEventListener('error', startup.tallyRecoverStartup, true)
try {
  sessionStorage.removeItem('tally-up:reloaded')
} catch {}
