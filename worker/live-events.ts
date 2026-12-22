import type { LiveEvent } from '../shared/live'

const groupLive = (env: Env, groupId: string) => env.LIVE.get(env.LIVE.idFromName(groupId))

/** Connects a member's app to its group's events. Check that they are a member first. */
export function openLive(env: Env, groupId: string, user: string, client: string): Promise<Response> {
  const params = new URLSearchParams({ user, client })
  return groupLive(env, groupId).fetch(`https://live/?${params}`, { headers: { upgrade: 'websocket' } })
}

/** Never throws: the change is saved, and an app that misses it catches up on its next refresh. */
export async function publishLive(env: Env, groupId: string, event: LiveEvent, except?: string) {
  try {
    await groupLive(env, groupId).publish(event, except)
  } catch (error) {
    console.warn('Live update not sent', error)
  }
}

/** Cuts off someone who left, then has everyone else drop what went with them. */
export async function publishRemoval(env: Env, groupId: string, userId: string) {
  try {
    await groupLive(env, groupId).remove(userId)
  } catch (error) {
    console.warn('Live connection not closed', error)
  }
  await publishLive(env, groupId, { type: 'all' })
}
