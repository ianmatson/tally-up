import { definitions, investigation } from './tools'
import { instructions, parseDraft, replySchema } from './prompt'
import { LIMITS, reserve, settle, type Scope } from './budget'

export const MODEL = 'gpt-6.2-sol'

export type Request = {
  instructions: string
  input: Record<string, unknown>[]
  tools: typeof definitions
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
export type Mention = { entryId: string; message: string }

export function cloudflareModel(env: Env, scope: Scope, runId: string, signal: AbortSignal): Model {
  return async (request, round) => {
    // Conservative UTF-8 upper bound including serialized tools and conversation,
    // plus headroom for provider framing. Reconcile against each round's usage.
    const input = new TextEncoder().encode(JSON.stringify(request)).byteLength + 1024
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
export async function investigate(db: D1Database, scope: Scope, mention: Mention, model: Model, now = new Date()) {
  const tools = await investigation(db, scope, now)
  const context = await tools.context(mention.entryId, mention.message)
  const input: Request['input'] = [{ role: 'user', content: JSON.stringify(context) }]
  const encoder = new TextEncoder()
  let remaining: number = LIMITS.tools
  let evidenceBytes = 0
  for (let round = 0; round < LIMITS.rounds; round++) {
    const canQuery = remaining > 0 && evidenceBytes < 10_000 && round + 1 < LIMITS.rounds
    const request: Request = {
      instructions,
      input: [...input], tools: canQuery ? definitions : [], reasoning: { effort: 'medium' }, store: false,
      max_output_tokens: LIMITS.outputPerRound,
      text: { format: { type: 'json_schema', name: 'commissioner', strict: true, schema: replySchema } },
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
      return parseDraft(raw, past)
    }
    if (!canQuery || calls.length > remaining) throw new Error('Tool limit')
    remaining -= calls.length
    for (const { name, arguments: args, call_id } of calls) {
      let fields: unknown
      try { fields = JSON.parse(args) } catch { fields = null }
      const serialized = JSON.stringify(await tools.query(name, fields))
      const bytes = encoder.encode(serialized).length
      const fits = bytes <= 6000 && evidenceBytes + bytes <= 14_000
      const output = fits ? serialized : '{"error":"Result too large. Narrow filters or answer from prior evidence."}'
      if (fits) evidenceBytes += bytes
      input.push({ type: 'function_call', name, arguments: args, call_id }, { type: 'function_call_output', call_id, output })
    }
  }
  throw new Error('Round limit')
}
