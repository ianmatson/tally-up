import type { QueryClient } from '@tanstack/svelte-query'
import type { GoalDetail, GroupDetail } from '$shared/api'
import { api } from './api'
import { withoutCommissionerReaction, withoutEffect } from './commissioner'
import { allGoalsKey, goalQuery, groupQuery } from './queries'

/** Refetch whatever the Commissioner's badges, pin, banner and reactions are drawn from. */
export function refreshEffects(queryClient: QueryClient, groupId: string, goals = false) {
  if (goals) queryClient.invalidateQueries({ queryKey: allGoalsKey })
  return queryClient.invalidateQueries({ queryKey: groupQuery(groupId).queryKey })
}

/** Forget effects in the cache straight away: one by id, or all of them. */
export function forgetEffects(queryClient: QueryClient, groupId: string, effectId?: string) {
  const group = queryClient.setQueryData(groupQuery(groupId).queryKey, (data: GroupDetail | undefined) => data && withoutEffect(data, effectId))
  for (const { id } of group?.goals ?? []) {
    queryClient.setQueryData(goalQuery(id).queryKey, (goal: GoalDetail | undefined) => goal && withoutCommissionerReaction(goal, effectId))
  }
}

/**
 * Mutation options for removing one badge, pin, banner or reaction, or every one when called without ids.
 * A failure refetches too, since the usual cause is that the effect is already gone.
 */
export const removeEffects = (queryClient: QueryClient, groupId: string) => ({
  mutationFn: async (effectIds: string[] | undefined) => {
    const base = `/groups/${groupId}/commissioner/effects`
    if (!effectIds) return api(base, { method: 'DELETE' })
    await Promise.all(effectIds.map((id) => api(`${base}/${id}`, { method: 'DELETE' })))
  },
  onSuccess: (_result: unknown, effectIds: string[] | undefined) => {
    if (effectIds) for (const id of effectIds) forgetEffects(queryClient, groupId, id)
    else forgetEffects(queryClient, groupId)
  },
  onSettled: () => refreshEffects(queryClient, groupId, true),
})
