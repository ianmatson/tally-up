<script lang="ts">
  import MailIcon from '@lucide/svelte/icons/mail'
  import BrandMark from '$lib/components/BrandMark.svelte'
  import EmailSignIn from '$lib/components/EmailSignIn.svelte'
  import LandingFeatures from '$lib/components/LandingFeatures.svelte'
  import LandingShowcase from '$lib/components/LandingShowcase.svelte'
  import TallyGlyph from '$lib/components/TallyGlyph.svelte'
  import { Badge } from '$lib/components/ui/badge'
  import { Button } from '$lib/components/ui/button'
  import { resolveRoute, router } from '$lib/router.svelte'
  import { takeSignInProblem } from '$lib/session'

  const signInHref = $derived(`/auth/google?next=${encodeURIComponent(router.url.pathname + router.url.search)}`)
  const isInvite = $derived(resolveRoute(router.url.pathname).name === 'join')
  let emailOpen = $state(false)
  const problem = takeSignInProblem()
</script>

<div class="min-h-dvh">
  <header class="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 pt-[env(safe-area-inset-top)] sm:px-6">
    <span class="flex items-center gap-2.5 text-[0.95rem] font-semibold tracking-tight"><BrandMark draw /> Tally Up</span>
    <Button href="#sign-in" variant="outline" size="sm">Sign in</Button>
  </header>

  <main class="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-8 pb-16 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:pt-16">
    <section class="rise-in flex flex-col items-start">
      {#if isInvite}
        <Badge variant="highlight" class="mb-5 h-6 px-3">You have been invited to a group</Badge>
      {/if}
      <h1 class="text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] sm:text-6xl lg:text-7xl">
        Hit your goals<br />
        <span class="relative inline-block">
          <span class="relative z-10 dark:text-highlight">together.</span>
          <span class="absolute inset-x-[-0.08em] bottom-[0.08em] -z-0 h-[0.38em] rounded-sm bg-highlight dark:hidden" aria-hidden="true"></span>
        </span>
      </h1>
      <p class="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">
        Pick a goal with your friends, log every rep and mile, and always know if the crew is on pace.
      </p>
      <div id="sign-in" tabindex="-1" class="mt-8 flex w-full max-w-sm scroll-mt-24 flex-col gap-2.5 outline-none">
      {#if problem}
        <p class="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">{problem}</p>
      {/if}
      <Button href={signInHref} size="lg" class="h-13 gap-3 px-6">
        <svg class="size-5" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
        </svg>
        {isInvite ? 'Continue with Google to join' : 'Continue with Google'}
      </Button>
      <Button variant="outline" size="lg" class="h-13 gap-3 px-6" onclick={() => (emailOpen = true)}>
        <MailIcon class="size-5" /> Continue with email
      </Button>
      </div>
      <p class="mt-3 text-sm text-muted-foreground">Free for friend groups. No app to install.</p>
    </section>

    <div class="rise-in [animation-delay:120ms]">
      <LandingShowcase />
    </div>
  </main>

  <LandingFeatures />

  <section class="mx-auto max-w-6xl px-4 pb-16 sm:px-6" aria-labelledby="cta-heading">
    <div class="relative overflow-hidden rounded-[28px] bg-highlight p-8 text-highlight-foreground sm:p-12">
      <TallyGlyph class="absolute -right-10 -bottom-14 size-72 opacity-10 sm:size-96" />
      <div class="relative flex flex-col items-start gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="cta-heading" class="max-w-md text-3xl leading-tight font-semibold tracking-[-0.035em] sm:text-4xl">Your crew's next goal starts today.</h2>
          <p class="mt-2 opacity-70">Free for friend groups. Set it up in a minute.</p>
        </div>
        <a
          href="#sign-in"
          class="inline-flex h-13 shrink-0 items-center rounded-full bg-highlight-foreground px-7 font-medium text-highlight transition-transform hover:-translate-y-0.5 active:translate-y-0"
        >
          Get started
        </a>
      </div>
    </div>
  </section>

  <EmailSignIn bind:open={emailOpen} />

  <footer class="mx-auto max-w-6xl px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground sm:px-6">
    <div class="flex flex-wrap items-center justify-between gap-3 border-t pt-6">
    <span class="flex items-center gap-2"><BrandMark size="sm" /> Tally Up</span>
    <nav class="flex gap-5">
      <a href="/privacy" class="hover:text-foreground">Privacy</a>
      <a href="/terms" class="hover:text-foreground">Terms</a>
    </nav>
    </div>
  </footer>
</div>
