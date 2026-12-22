import type { Entry, GoalDetail } from '$shared/api'
import { componentShares, inWindow } from './progress'

export type EntryImpact = {
  /** Share of the goal the entry earned. Zero when it was all past the activity targets. */
  contribution: number
  /** Activities where this is the member's single biggest log of the goal. */
  bests: string[]
  /** The member's most valuable log of the goal. Only set on goals with too many activities for `bests`. */
  biggest: boolean
}

type ScoredGoal = Pick<GoalDetail, 'startDate' | 'endDate' | 'components' | 'reachedOn' | 'cutShort' | 'marks'>

/** What an entry was worth. Nothing for one outside the goal's dates, which never counted. */
export function entryImpact(goal: ScoredGoal, entry: Pick<Entry, 'id' | 'date' | 'amounts'>): EntryImpact | undefined {
  if (!inWindow(goal, entry)) return undefined
  const shares = componentShares(goal.components)
  const targets = new Map(goal.components.map((c) => [c.id, c.target]))
  const contribution = entry.amounts.reduce((sum, { componentId, amount }) => {
    const target = targets.get(componentId)
    if (target === undefined) return sum
    const tooLate = entry.date > (goal.reachedOn[componentId] ?? goal.endDate)
    const counted = tooLate ? 0 : (goal.cutShort[entry.id]?.[componentId] ?? amount)
    return sum + (counted / target) * shares.get(componentId)!
  }, 0)
  return { contribution, bests: goal.marks.bests[entry.id] ?? [], biggest: goal.marks.biggest.includes(entry.id) }
}
