import type { CommentMention, Member } from '$shared/api'
import { COMMISSIONER_NAME, COMMISSIONER_TAG } from './commissioner'

const WORD = String.raw`\p{L}\p{M}\p{N}_`
// The same boundary the server uses to find tags: an @ that does not continue a word or another tag.
const TYPING = new RegExp(`(?:^|[^${WORD}@])@([${WORD}]{0,40})$`, 'u')
const WORD_AHEAD = new RegExp(`^[${WORD}]*`, 'u')
const JOINS_TAG = new RegExp(`[${WORD}@]$`, 'u')
const STARTS_WORD = new RegExp(`^[${WORD}@]`, 'u')
const COMMISSIONER_ALIASES = ['commissioner', 'commish']

export type MentionOption = { handle: string; name: string; avatarUrl: string | null; ai: boolean }
export type MentionSegment = { text: string; userId?: string }
type Edit = { text: string; caret: number }

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The tag being typed at the caret: where its @ sits and what follows it so far. */
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const match = TYPING.exec(text.slice(0, caret))
  return match ? { start: caret - match[1].length - 1, query: match[1] } : null
}

/** Who the query could mean, best match first. Matches a handle, any part of a name, or the name run together. */
export function mentionOptions(
  members: readonly Pick<Member, 'id' | 'name' | 'avatarUrl'>[],
  handles: Map<string, string>,
  query: string,
  { exclude, commissioner = false }: { exclude?: string; commissioner?: boolean } = {},
): MentionOption[] {
  const q = fold(query)
  const ranked: { option: MentionOption; rank: number }[] = []
  if (commissioner && COMMISSIONER_ALIASES.some((alias) => alias.startsWith(q))) {
    ranked.push({ option: { handle: COMMISSIONER_TAG, name: COMMISSIONER_NAME, avatarUrl: null, ai: true }, rank: -1 })
  }
  for (const member of members) {
    const handle = handles.get(member.id)
    if (!handle || member.id === exclude) continue
    const name = fold(member.name)
    const rank = fold(handle.slice(1)).startsWith(q) ? 0 : name.split(/\s+/).some((part) => part.startsWith(q)) || name.replace(/\s+/g, '').startsWith(q) ? 1 : null
    if (rank !== null) ranked.push({ option: { handle, name: member.name, avatarUrl: member.avatarUrl, ai: false }, rank })
  }
  return ranked.sort((a, b) => a.rank - b.rank || a.option.name.localeCompare(b.option.name)).map(({ option }) => option)
}

/** Swaps the tag being typed for the chosen handle, spaced from any word after it. Null when it would not fit. */
export function completeMention(draft: string, start: number, caret: number, handle: string, limit: number): Edit | null {
  const rest = draft.slice(caret)
  const after = rest.slice(WORD_AHEAD.exec(rest)![0].length)
  const inserted = handle + (STARTS_WORD.test(after) || !after ? ' ' : '')
  const text = draft.slice(0, start) + inserted + after
  return text.length > limit ? null : { text, caret: start + inserted.length }
}

/** Puts a bare @ over the selection, spaced so it starts a tag. Null when it would not fit. */
export function startMention(draft: string, start: number, end: number, limit: number): Edit | null {
  const before = draft.slice(0, start)
  const inserted = (JOINS_TAG.test(before) ? ' ' : '') + '@'
  const text = before + inserted + draft.slice(end)
  return text.length > limit ? null : { text, caret: before.length + inserted.length }
}

/** Splits a stored comment into plain text and the member tags the server found in it. */
export function mentionSegments(body: string, mentions: readonly CommentMention[] = []): MentionSegment[] {
  const segments: MentionSegment[] = []
  let at = 0
  for (const { userId, start, end } of mentions) {
    if (start < at || end <= start || end > body.length) continue
    if (start > at) segments.push({ text: body.slice(at, start) })
    segments.push({ text: body.slice(start, end), userId })
    at = end
  }
  if (at < body.length) segments.push({ text: body.slice(at) })
  return segments
}
