import type { CommentMention, Member } from '../shared/api'
import { memberMentions } from '../shared/social'

export const INSERT_AMOUNTS_SQL = `INSERT INTO entry_amounts (entry_id, component_id, amount)
  SELECT ?, json_extract(value, '$.componentId'), json_extract(value, '$.amount') FROM json_each(?)`
export const CLEAR_AMOUNTS_SQL = 'DELETE FROM entry_amounts WHERE entry_id = ?'
export const GOAL_COMPONENT_COUNT_SQL = 'SELECT COUNT(*) AS n FROM components WHERE goal_id = ? AND id IN (SELECT value FROM json_each(?))'
export const DELETE_EMPTY_ENTRIES_SQL = 'DELETE FROM entries WHERE goal_id = ? AND NOT EXISTS (SELECT 1 FROM entry_amounts a WHERE a.entry_id = entries.id)'
export const ENTRY_ACTIVITY_SQL = `SELECT a.amount, c.unit, c.name FROM entry_amounts a
  JOIN components c ON c.id = a.component_id WHERE a.entry_id = ? ORDER BY c.position`

/** A column listing the member tags saved for entry `e`'s note, in reading order. */
export const NOTE_MENTIONS_COLUMN = `(SELECT json_group_array(json_object('userId', user_id, 'start', start_offset, 'end', end_offset))
  FROM (SELECT user_id, start_offset, end_offset FROM entry_mentions WHERE entry_id=e.id ORDER BY start_offset)) AS mentionsJson`

/** The members a note tags. Resolved only against the entry's group, never from IDs the client sends. */
export async function noteMentions(db: D1Database, groupId: string, note: string | null): Promise<CommentMention[]> {
  if (!note?.includes('@')) return []
  const { results } = await db.prepare(`SELECT u.id, u.name FROM memberships m JOIN users u ON u.id=m.user_id
    WHERE m.group_id=?`).bind(groupId).all<Pick<Member, 'id' | 'name'>>()
  return memberMentions(note, results)
}

/** Replaces an entry's saved tags. Run in the same batch as the write that sets its note. */
export function mentionStatements(db: D1Database, entryId: string, groupId: string, mentions: CommentMention[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM entry_mentions WHERE entry_id = ?').bind(entryId),
    db.prepare(`INSERT INTO entry_mentions (entry_id, group_id, user_id, start_offset, end_offset)
      SELECT ?, ?, json_extract(value, '$.userId'), json_extract(value, '$.start'), json_extract(value, '$.end')
      FROM json_each(?)`).bind(entryId, groupId, JSON.stringify(mentions)),
  ]
}
