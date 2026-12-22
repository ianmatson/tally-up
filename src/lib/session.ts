import { toast } from 'svelte-sonner'
import { SIGN_IN_PROBLEM_PARAM, type SignInProblem } from '$shared/api'
import { api } from './api'
import { unsubscribeDevice } from './push'
import { navigate } from './router.svelte'

const PROBLEMS: Record<SignInProblem, string> = {
  failed: 'Google sign-in did not finish. Try again, or continue with email.',
  unverified: 'Google has not verified the email on that account. Continue with email instead.',
}

/** What went wrong with a Google sign-in that just sent someone back here. Drops it from the address, so a reload does not repeat it. */
export function takeSignInProblem(): string | null {
  const url = new URL(window.location.href)
  const problem = url.searchParams.get(SIGN_IN_PROBLEM_PARAM)
  if (!problem) return null
  url.searchParams.delete(SIGN_IN_PROBLEM_PARAM)
  navigate(url.pathname + url.search, { replace: true })
  return Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem as SignInProblem] : null
}

export async function signOut() {
  await unsubscribeDevice().catch(() => {})
  const response = await fetch('/auth/logout', { method: 'POST' }).catch(() => null)
  if (!response?.ok) {
    toast.error('Could not sign out. Try again.')
    return
  }
  window.location.replace('/')
}

export async function deleteAccount(userId: string) {
  await api('/me', { method: 'DELETE', body: { userId } })
  await unsubscribeDevice().catch(() => {})
  window.location.replace('/')
}
