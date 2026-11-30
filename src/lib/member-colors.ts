import type { Member } from '$shared/api'
import { type MemberScore, rankBy } from './progress'

export const PALETTE_SIZE = 8
export const OTHER_COLOR = 'var(--series-other)'

/**
 * One color per member, shared by the leaderboard chart and the progress bars so a member is the same color everywhere.
 * Small groups color by join order so colors stay put; larger groups color the top contributors and gray out the rest.
 */
export function memberColors(members: Member[], scores: MemberScore[]): Map<string, string> {
  const order = members.length <= PALETTE_SIZE || scores.length === 0 ? members : rankBy(scores, (s) => s.contribution).map((r) => r.item.member)
  return new Map(order.map((m, i) => [m.id, i < PALETTE_SIZE ? `var(--series-${i + 1})` : OTHER_COLOR]))
}
