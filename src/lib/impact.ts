import type { GoalDetail } from '$shared/api'
import { creditEntries } from './progress'

/** A member needs this many logs before one of them can be called their best. */
const BEST_FROM = 3
/**
 * Goals with more activities than this mark each member's single biggest log instead of a best per activity,
 * which would otherwise put a mark on most of the feed.
 */
const ACTIVITY_BESTS_UP_TO = 5

export type EntryImpact = {
  /** Share of the goal the entry earned. Zero when it was all past the activity targets. */
  contribution: number
  /** Activities where this is the member's single biggest log of the goal. */
  bests: string[]
  /** The member's most valuable log of the goal. Only set on goals with too many activities for `bests`. */
  biggest: boolean
}

type Best = { count: number; best: number; entryId: string | null }

/** Tracks the largest value seen for a key. A tie has no single best, so nothing is marked until one log stands alone. */
function note(bests: Map<string, Best>, key: string, value: number, entryId: string) {
  const best = bests.get(key) ?? { count: 0, best: 0, entryId: null }
  best.count++
  if (value > best.best) Object.assign(best, { best: value, entryId })
  else if (value === best.best) best.entryId = null
  bests.set(key, best)
}

/** What each entry was worth, and which entries hold a member's biggest log. */
export function entryImpacts(goal: Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'entries'>) {
  const impacts = new Map<string, EntryImpact & { userId: string }>()
  const byActivity = new Map<string, Best & { componentId?: string }>()
  for (const line of creditEntries(goal)) {
    const impact = impacts.get(line.id) ?? { userId: line.userId, contribution: 0, bests: [], biggest: false }
    impact.contribution += line.contribution
    impacts.set(line.id, impact)
    const key = `${line.userId}\n${line.componentId}`
    note(byActivity, key, line.amount, line.id)
    byActivity.get(key)!.componentId = line.componentId
  }

  if (goal.components.length <= ACTIVITY_BESTS_UP_TO) {
    for (const best of byActivity.values()) {
      if (best.count >= BEST_FROM && best.entryId) impacts.get(best.entryId)!.bests.push(best.componentId!)
    }
  } else {
    const byMember = new Map<string, Best>()
    for (const [entryId, impact] of impacts) note(byMember, impact.userId, impact.contribution, entryId)
    for (const best of byMember.values()) {
      if (best.count >= BEST_FROM && best.entryId) impacts.get(best.entryId)!.biggest = true
    }
  }

  let largest = 0
  for (const impact of impacts.values()) largest = Math.max(largest, impact.contribution)
  return { impacts: impacts as Map<string, EntryImpact>, largest }
}
