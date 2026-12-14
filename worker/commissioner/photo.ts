import { PHOTO_MAX_BYTES, PHOTO_TYPE } from '../photos'
import type { Scope } from './budget'
import type { Mention } from './agent'

// The server snapshots the key when a member tags the Commissioner. Recheck
// membership, the tag and the attachment before and after reading from R2.
export async function readSharedPhoto(env: Env, scope: Scope, id: string, mention: Mention) {
  const key = mention.photoKey
  if (!key) return null
  const authorized = () => env.DB.prepare(`SELECT 1 FROM photos p JOIN entries e ON e.id=p.entry_id
    JOIN goals g ON g.id=e.goal_id JOIN commissioner_groups b ON b.group_id=g.group_id
    JOIN comments c ON c.entry_id=e.id
    JOIN commissioner_replies r ON r.comment_id=c.id AND r.session=b.session
    JOIN memberships m ON m.group_id=g.group_id AND m.user_id=c.user_id
    WHERE p.key=? AND e.id=? AND c.user_id=? AND g.id=? AND g.group_id=?
      AND b.session=? AND r.id=? AND r.status='pending'`)
    .bind(key, mention.entryId, scope.actor, scope.goalId, scope.groupId, scope.session, id).first()
  if (!await authorized()) return null
  const file = await env.PHOTOS.get(key)
  if (!file || file.size > PHOTO_MAX_BYTES) return null
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || !await authorized()) return null
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `data:${PHOTO_TYPE};base64,${btoa(binary)}`
}
