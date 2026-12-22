import { publishLive } from '../live-events'
import { effectStatements } from './effects'
import { readSharedPhoto } from './photo'
import { BudgetExceeded, type Scope } from './budget'
import { DEFAULT_PERSONALITY } from './prompt'
import { cloudflareModel, investigate, type Mention, type Model } from './agent'

export async function configure(db: D1Database, id: string, enabled: boolean, reset = false) {
  if (enabled && !reset) {
    // Only the group that has titles can have one. Everything else here follows from this row existing.
    await db.prepare('INSERT OR IGNORE INTO commissioner_groups (group_id,session) SELECT group_id,? FROM achievement_groups WHERE group_id=?')
      .bind(crypto.randomUUID(), id).run()
    return
  }
  await db.batch([
    reset ? db.prepare('UPDATE commissioner_groups SET session=? WHERE group_id=?').bind(crypto.randomUUID(), id)
      : db.prepare('DELETE FROM commissioner_groups WHERE group_id=?').bind(id),
    db.prepare(`UPDATE commissioner_replies SET group_note=NULL,goal_note=NULL,
      status=CASE WHEN status='pending' THEN 'unavailable' ELSE status END WHERE group_id=?`).bind(id),
  ])
}

// Saving the default, or nothing, goes back to following the built-in sheet as it changes.
export async function setPersonality(db: D1Database, id: string, personality: string | null) {
  if (!personality || personality === DEFAULT_PERSONALITY)
    await db.prepare('DELETE FROM commissioner_personalities WHERE group_id=?').bind(id).run()
  else await db.prepare(`INSERT INTO commissioner_personalities (group_id,body) VALUES (?,?)
    ON CONFLICT(group_id) DO UPDATE SET body=excluded.body`).bind(id, personality).run()
}

/** What a member tagged the Commissioner in: a comment, or the note of their own entry. */
export type Tagged = { commentId: string } | { entryId: string }

/** Opens a pending reply for a tag its author wrote. Null when that comment or note already has one. */
export async function startMention(db: D1Database, tagged: Tagged, scope: Scope) {
  const id = crypto.randomUUID()
  const insert = 'commentId' in tagged
    ? db.prepare(`INSERT OR IGNORE INTO commissioner_replies (id,comment_id,group_id,goal_id,session,status,created_at)
      SELECT ?,c.id,g.group_id,g.id,b.session,'pending',? FROM comments c
      JOIN entries e ON e.id=c.entry_id JOIN goals g ON g.id=e.goal_id
      JOIN commissioner_groups b ON b.group_id=g.group_id
      WHERE c.id=? AND c.user_id=? AND g.group_id=? AND g.id=? AND b.session=?`)
      .bind(id, Date.now(), tagged.commentId, scope.actor, scope.groupId, scope.goalId, scope.session)
    : db.prepare(`INSERT OR IGNORE INTO commissioner_replies (id,entry_id,group_id,goal_id,session,status,created_at)
      SELECT ?,e.id,g.group_id,g.id,b.session,'pending',? FROM entries e
      JOIN goals g ON g.id=e.goal_id JOIN commissioner_groups b ON b.group_id=g.group_id
      WHERE e.id=? AND e.user_id=? AND g.group_id=? AND g.id=? AND b.session=?`)
      .bind(id, Date.now(), tagged.entryId, scope.actor, scope.groupId, scope.goalId, scope.session)
  return (await insert.run()).meta.changes ? id : null
}

// Local browser smoke tests exercise the real tool and publication paths without
// a remote model. Use the separate read-only CLI for actual wording experiments.
const fixture: Model = async (request, round) => {
  const usage = { input_tokens: 0, output_tokens: 0 }
  if (!round) return { status: 'completed', usage, output: [
    { type: 'function_call', name: 'get_goal_progress', arguments: '{}', call_id: 'progress' },
  ] }
  const { percent } = JSON.parse(String(request.input.at(-1)?.output))
  const text = JSON.stringify({ takes: [`[Local simulation] The group has completed ${percent}% of the goal.`], pick: 1, groupNote: null, goalNote: null })
  return { status: 'completed', usage, output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }
}

export async function answerMention(env: Env, scope: Scope, id: string, mention: Mention, model?: Model) {
  try {
    const signal = AbortSignal.timeout(24_000)
    const provider = import.meta.env.DEV && !import.meta.env.COMMISSIONER_LIVE ? fixture : cloudflareModel(env, scope, id, signal)
    const draft = await investigate(env.DB, scope, mention, model ?? provider, new Date(),
      () => readSharedPhoto(env, scope, id, mention))
    if (signal.aborted) throw new Error('Timeout')
    const now = Date.now()
    const publish = env.DB.prepare(`UPDATE commissioner_replies SET group_note=?,goal_note=?,created_at=?,status='answered'
      WHERE id=? AND status='pending' AND EXISTS (
        SELECT 1 FROM commissioner_groups b JOIN memberships m ON b.group_id=m.group_id
        WHERE b.group_id=? AND b.session=? AND m.user_id=?)`)
      .bind(draft.groupNote, draft.goalNote, now, id, scope.groupId, scope.session, scope.actor)
    // The reply is a comment with no author, under the run's id, and only exists if the run was just published.
    const comment = env.DB.prepare(`INSERT INTO comments (id,entry_id,user_id,body,created_at,reply_to)
      SELECT r.id,coalesce(c.entry_id,r.entry_id),NULL,?,r.created_at,r.comment_id FROM commissioner_replies r
      LEFT JOIN comments c ON c.id=r.comment_id WHERE r.id=? AND r.status='answered' AND r.created_at=?`)
      .bind(draft.reply, id, now)
    await env.DB.batch([publish, comment, ...(draft.effect ? effectStatements(env.DB, draft.effect, id, scope.groupId, now) : [])])
    if (draft.effect) await publishLive(env, scope.groupId, { type: 'group' })
  } catch (err) {
    const limited = err instanceof BudgetExceeded || (err instanceof Error && /\b429\b/.test(err.message))
    if (!limited) console.warn('Commissioner reply unavailable', id, err instanceof Error ? err.name : 'unknown')
    await env.DB.prepare("UPDATE commissioner_replies SET status=? WHERE id=? AND status='pending'")
      .bind(limited ? 'limited' : 'unavailable', id).run()
  }
  // Everyone hears about it, whoever asked: the reply, or that there will not be one.
  await publishLive(env, scope.groupId, { type: 'thread', goalId: scope.goalId, entryId: mention.entryId })
}
