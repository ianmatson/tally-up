import type { CommentMention, Member } from './api'

export const QUICK_REACTIONS = ['👍', '🔥', '💪', '👏', '🎉', '😂', '❤️', '😮'] as const

const REDUNDANT_VARIATION_SELECTOR = /^(\p{Emoji_Presentation})️$/u

export const normalizeReaction = (emoji: string) => emoji.replace(REDUNDANT_VARIATION_SELECTOR, '$1')

const tagPattern = /(?:^|[^\p{L}\p{M}\p{N}_@])(@[\p{L}\p{M}\p{N}_]+)(?![\p{L}\p{M}\p{N}_@])/gu
const key = (handle: string) => handle.toLowerCase().normalize('NFC')
const reserved = new Set(['@commissioner', '@commish'])

export function mentionsCommissioner(body: string) {
  for (const [, tag] of body.matchAll(tagPattern)) if (reserved.has(key(tag))) return true
  return false
}

type NamedMember = Pick<Member, 'id' | 'name'>

/** Use first names where unambiguous. Reserve both bot aliases even in groups with AI off. */
export function memberHandles(members: readonly NamedMember[]): Map<string, string> {
  const names = members.map(({ id, name }) => {
    const [first = 'member', last = ''] = name.normalize('NFC').split(/\s+/)
      .map(part => part.replace(/[^\p{L}\p{M}\p{N}_]/gu, '')).filter(Boolean)
    return { id, base: '@' + first, initial: Array.from(last)[0] ?? '' }
  })
  const counts = new Map<string, number>()
  for (const { base } of names) counts.set(key(base), (counts.get(key(base)) ?? 0) + 1)

  // Reserve natural names before assigning generated ones. Both sides must agree
  // even if a roster is sorted differently in the picker and the database.
  const used = new Set([...reserved, ...counts.keys()])
  const handles = new Map<string, string>()
  for (const { id, base, initial } of names.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    let handle = base
    if (reserved.has(key(base)) || counts.get(key(base))! > 1) {
      const stem = base + initial
      handle = stem
      let suffix = 1
      while (used.has(key(handle))) handle = stem + suffix++
      used.add(key(handle))
    }
    handles.set(id, handle)
  }
  return handles
}

export function memberMentions(body: string, members: readonly NamedMember[]): CommentMention[] {
  const byHandle = new Map(Array.from(memberHandles(members), ([id, handle]) => [key(handle), id]))
  const mentions: CommentMention[] = []
  for (const match of body.matchAll(tagPattern)) {
    const userId = byHandle.get(key(match[1]))
    if (!userId) continue
    const end = match.index + match[0].length
    mentions.push({ userId, start: end - match[1].length, end })
  }
  return mentions
}
