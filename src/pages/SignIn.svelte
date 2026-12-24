<script lang="ts">
  import MailIcon from '@lucide/svelte/icons/mail'
  import type { GoalTemplate } from '$shared/goal-template'
  import { resolveRoute } from '$shared/routes'
  import BrandMark from '$lib/components/BrandMark.svelte'
  import EmailSignIn from '$lib/components/EmailSignIn.svelte'
  import GoalTemplateCard from '$lib/components/GoalTemplateCard.svelte'
  import { Badge } from '$lib/components/ui/badge'
  import { Button } from '$lib/components/ui/button'
  import { router } from '$lib/router.svelte'
  import { takeSignInProblem } from '$lib/session'
  import { SITE_HOME } from '$lib/site'

  /** `template` is the goal from the link they followed, if there was one. */
  let { template }: { template: GoalTemplate | null } = $props()

  const signInHref = $derived(`/auth/google?next=${encodeURIComponent(router.url.pathname + router.url.search)}`)
  const isInvite = $derived(resolveRoute(router.url.pathname).name === 'join')
  let emailOpen = $state(false)
  const problem = takeSignInProblem()
</script>

<!-- target="_self" leaves the app: without it the router would open the app's own home. -->
<div class="mx-auto flex min-h-dvh max-w-sm flex-col px-4 pt-[env(safe-area-inset-top)] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
  <main class="rise-in flex flex-1 flex-col items-center justify-center py-12 text-center">
    <a href={SITE_HOME} target="_self" class="rounded-full" aria-label="Tally Up home"><BrandMark size="lg" draw /></a>
    {#if isInvite}
      <Badge variant="highlight" class="mt-6 h-6 px-3">You have been invited to a group</Badge>
    {/if}
    <h1 class="mt-5 text-3xl font-semibold tracking-tight">{isInvite ? 'Join the group on Tally Up' : template ? 'Sign in to start this goal' : 'Sign in to Tally Up'}</h1>
    <p class="mt-2 text-balance text-muted-foreground">{isInvite ? "Your reps and miles will count toward the group's goal." : "Pick one workout goal with friends. See how close you are each time someone logs a workout."}</p>
    {#if template}<div class="mt-6 w-full"><GoalTemplateCard {template} /></div>{/if}
    <div class="mt-8 flex w-full flex-col gap-2.5">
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
    <p class="mt-4 text-sm text-muted-foreground">
      New here? Either one creates your free account.
      <a href={SITE_HOME} target="_self" class="mx-auto mt-1 block w-fit underline underline-offset-4 hover:text-foreground">See how it works</a>
    </p>
  </main>

  <EmailSignIn bind:open={emailOpen} />

  <nav class="flex justify-center gap-5 text-sm text-muted-foreground" aria-label="Legal">
    <a href="{SITE_HOME}privacy" class="hover:text-foreground">Privacy</a>
    <a href="{SITE_HOME}terms" class="hover:text-foreground">Terms</a>
  </nav>
</div>
