import { definitions, investigation } from './tools'
import { effectTools, photoTool, type Effect } from './effects'
import { instructionsFor, parseDraft, replySchema, type Draft } from './prompt'
import { LIMITS, reserve, settle, type Scope } from './budget'

export const MODEL = 'gpt-6.2-sol'

export type Request = {
  instructions: string
  input: Record<string, unknown>[]
  tools: (typeof definitions[number] | typeof photoTool)[]
  text: { format: { type: 'json_schema'; name: string; strict: boolean; schema: typeof replySchema } }
  reasoning: { effort: 'medium' }
  max_output_tokens: number
  store: false
}
type FunctionCall = { type: 'function_call'; name: string; arguments: string; call_id: string }
export type Turn = {
  status: string
  usage: { input_tokens: number; output_tokens: number }
  output: (FunctionCall | { type: 'message'; content: { type: string; text?: string }[] })[]
}
export type Model = (request: Request, round: number) => Promise<Turn>
export type Mention = { entryId: string; message: string; commentId?: string; photoKey?: string | null }

export function cloudflareModel(env: Env, scope: Scope, runId: string, signal: AbortSignal): Model {
  return async (request, round) => {
    // Conservative UTF-8 upper bound including serialized tools and conversation,
    // plus headroom for provider framing. Reconcile against each round's usage.
    // A single low-detail image is billed as vision input, not base64 text.
    let vision = 0
    const text = JSON.stringify(request, (key, value) => {
      if (key !== 'image_url') return value
      vision += 4096
      return ''
    })
    const input = new TextEncoder().encode(text).byteLength + 1024 + vision
    if (input > 42_000 || signal.aborted) throw new Error('Request limit')
    await reserve(env.DB, scope, runId, round, input)
    const result = await env.AI.run(`openai/${MODEL}`, request, {
      signal,
      gateway: { id: 'tally-commissioner', skipCache: true, collectLog: false, retries: { maxAttempts: 1 } },
    })
    const turn = result as Turn
    await settle(env.DB, runId, round, turn.usage.input_tokens, turn.usage.output_tokens)
    return turn
  }
}

function readAnswer(turn: Turn) {
  const message = turn.output.find(item => item.type === 'message')
  const text = message?.content.find(part => part.type === 'output_text')?.text
  if (turn.status !== 'completed' || !text) throw new Error('Missing reply')
  return JSON.parse(text)
}

// Model calls and query results are data only. The caller chooses if/where to publish.
export async function investigate(db: D1Database, scope: Scope, mention: Mention, model: Model,
  now = new Date(), readPhoto?: () => Promise<string | null>): Promise<Draft & { effect?: Effect }> {
  const tools = await investigation(db, scope, now)
  const custom = await db.prepare('SELECT body FROM commissioner_personalities WHERE group_id=?')
    .bind(scope.groupId).first<{ body: string }>()
  const instructions = instructionsFor(custom?.body)
  const context = await tools.context(mention.entryId, mention.message, mention.commentId)
  const actions = effectTools.filter(tool => {
    if (tool.name === 'pin_comment') return !context.pinnedComment
    if (tool.name === 'unpin_comment') return !!context.pinnedComment
    if (tool.name === 'remove_badge') return context.badges.length > 0
    return true
  })
  let photoAvailable = !!readPhoto && !!mention.photoKey
  let image: string | null = null
  let effect: Effect | undefined
  const input: Request['input'] = [{ role: 'user', content: JSON.stringify(context) }]
  const encoder = new TextEncoder()
  let remaining: number = LIMITS.tools
  let evidenceBytes = 0
  for (let round = 0; round < LIMITS.rounds; round++) {
    const canQuery = remaining > 0 && evidenceBytes < 10_000 && round + 1 < LIMITS.rounds
    const available: Request['tools'] = canQuery ? [...definitions] : []
    if (canQuery && !effect) available.push(...actions)
    if (canQuery && photoAvailable) available.push(photoTool)
    const request: Request = {
      instructions,
      input: [...input], tools: available, reasoning: { effort: 'medium' }, store: false,
      max_output_tokens: LIMITS.outputPerRound,
      text: { format: { type: 'json_schema', name: 'commissioner', strict: true, schema: replySchema } },
    }
    if (image) {
      request.input.push({ role: 'user', content: [{ type: 'input_image', image_url: image, detail: 'low' }] })
      image = null
    }
    const turn = await model(request, round)
    if (turn.status !== 'completed') throw new Error('Incomplete turn')
    const calls = turn.output.filter(item => item.type === 'function_call')
    if (!calls.length) {
      const raw = readAnswer(turn)
      const past = [
        ...context.recentReplies.map(r => r.reply),
        ...context.thread.lastFiveComments.flatMap(c => c.answer ? [c.answer] : []),
      ]
      const draft = parseDraft(raw, past)
      // If moderation or repetition displaced the pick, drop its action too.
      const selected = raw.takes[raw.pick - 1]
      if (effect && typeof selected === 'string' && draft.reply === selected.trim()) return { ...draft, effect }
      return draft
    }
    if (!canQuery || calls.length > remaining) throw new Error('Tool limit')
    remaining -= calls.length
    for (const { name, arguments: args, call_id } of calls) {
      let fields: unknown
      try { fields = JSON.parse(args) } catch { fields = null }
      let result: unknown
      if (name === photoTool.name) {
        if (photoAvailable && readPhoto && fields && typeof fields === 'object' && !Array.isArray(fields) && !Object.keys(fields).length) {
          photoAvailable = false
          image = await readPhoto().catch(() => null)
          result = image ? { photo: 'Attached to this turn only.' } : { error: 'That photo is no longer available.' }
        } else result = { error: 'Photo unavailable.' }
      } else if (effectTools.some(t => t.name === name)) {
        const proposed = effect ? 'Only one action per reply.' : tools.propose(name, fields)
        if (typeof proposed === 'string') result = { error: proposed }
        else {
          effect = proposed
          result = { accepted: name, status: 'Will apply with your reply.' }
        }
      } else result = await tools.query(name, fields)
      const serialized = JSON.stringify(result)
      const bytes = encoder.encode(serialized).length
      const fits = bytes <= 6000 && evidenceBytes + bytes <= 14_000
      const output = fits ? serialized : '{"error":"Result too large. Narrow filters or answer from prior evidence."}'
      if (fits) evidenceBytes += bytes
      input.push({ type: 'function_call', name, arguments: args, call_id }, { type: 'function_call_output', call_id, output })
    }
  }
  throw new Error('Round limit')
}
