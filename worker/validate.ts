import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { COMPONENT_PERIODS, type ComponentInput, type ComponentPeriod, type EntryInput, type GoalInput, type PushSubscriptionInput } from '../shared/api'
import { daysBetween, isIsoDate } from '../shared/dates'
import { weightsFromRelations } from '../shared/relative-weights'
import { LIMITS } from '../shared/limits'

export function badRequest(message: string): never {
  throw new HTTPException(400, { message })
}

export async function jsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch (error) {
    if (error instanceof SyntaxError) badRequest('Expected a JSON object')
    throw error
  }
}

type Body = Record<string, unknown>

function asBody(value: unknown): Body {
  if (!value || typeof value !== 'object') badRequest('Expected a JSON object')
  return value as Body
}

function text(value: unknown, field: string, max: number = LIMITS.name): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (!trimmed || trimmed.length > max) badRequest(`${field} must be 1 to ${max} characters`)
  return trimmed
}

function positiveNumber(value: unknown, field: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) badRequest(`${field} must be greater than 0`)
  if (value > max) badRequest(`${field} must be at most ${max.toLocaleString('en-US')}`)
  return value
}

function timestamp(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) badRequest(`${field} must be a valid date and time`)
  return value
}

function isoDate(value: unknown, field: string): string {
  if (!isIsoDate(value)) badRequest(`${field} must be a valid date`)
  return value
}

export function parseRole(value: unknown): 'member' | 'admin' {
  const { role } = asBody(value)
  if (role !== 'member' && role !== 'admin') badRequest('Choose admin or member')
  return role
}

export function parseEnabled(value: unknown, feature: string): boolean {
  const { enabled } = asBody(value)
  if (typeof enabled !== 'boolean') badRequest(`Choose whether to enable ${feature}`)
  return enabled
}

// null resets to the default. The byte cap keeps a long sheet in a multi-byte script inside the model request limit.
export function parsePersonality(value: unknown): string | null {
  const { personality } = asBody(value)
  if (personality === null) return null
  if (typeof personality !== 'string') badRequest('Personality must be text')
  const sheet = personality.replace(/\r\n?/g, '\n').trim()
  if (!sheet) return null
  if (sheet.length > LIMITS.personality || new TextEncoder().encode(sheet).byteLength > 2 * LIMITS.personality)
    badRequest(`Personality must be at most ${LIMITS.personality.toLocaleString('en-US')} characters`)
  return sheet
}

export function parseName(value: unknown): string {
  return text(asBody(value).name, 'Group name')
}

function isUsableTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

const timeZoneOrUtc = (value: unknown) => (typeof value === 'string' && isUsableTimeZone(value) ? value : 'UTC')

export function parseNewGroup(value: unknown): { name: string; timezone: string } {
  return { name: parseName(value), timezone: timeZoneOrUtc(asBody(value).timezone) }
}

export type ParsedComponent = ComponentInput & { weight: number }
export type ParsedGoal = Omit<GoalInput, 'components'> & { components: ParsedComponent[] }

type RawComponent = ComponentInput & { legacyWeight?: number }

function parseComponent(value: unknown): RawComponent {
  const body = asBody(value)
  return {
    id: typeof body.id === 'string' ? body.id : undefined,
    name: text(body.name, 'Activity name'),
    unit: text(body.unit, 'Unit', LIMITS.unit),
    target: positiveNumber(body.target, 'Target', LIMITS.target),
    relativeTo: typeof body.relativeTo === 'number' && Number.isSafeInteger(body.relativeTo) ? body.relativeTo : null,
    ratio: body.ratio === null || body.ratio === undefined ? null : positiveNumber(body.ratio, 'Worth', LIMITS.amount),
    legacyWeight: body.weight === undefined ? undefined : positiveNumber(body.weight, 'Share of goal', LIMITS.amount),
    period: parsePeriod(body.period),
  }
}

/**
 * Every component after the first must say what it is worth next to one above it, so the links always reach the first.
 * Clients from before relations send only weights; those become relations to the first component.
 */
function withRelations(components: RawComponent[]): ParsedComponent[] {
  const related = components.every((c, i) => i === 0 || (c.relativeTo !== null && c.relativeTo >= 0 && c.relativeTo < i && c.ratio !== null))
  const legacy = !related && components.every((c) => c.legacyWeight !== undefined)
  if (!related && !legacy) badRequest('Set what each activity is worth compared with one above it')
  const rate = (c: RawComponent) => c.legacyWeight! / c.target
  const relations = components.map(({ legacyWeight: _, ...c }, i) => {
    if (i === 0) return { ...c, relativeTo: null, ratio: null }
    return legacy ? { ...c, relativeTo: 0, ratio: rate(components[i]) / rate(components[0]) } : c
  })
  const weights = weightsFromRelations(relations)
  if (!weights.every((w) => Number.isFinite(w) && w > 0)) badRequest('Those worths make an activity count for nothing')
  return relations.map((c, i) => ({ ...c, weight: weights[i] }))
}

function parsePeriod(value: unknown): ComponentPeriod | undefined {
  if (value === undefined) return undefined
  return COMPONENT_PERIODS.find((p) => p === value) ?? badRequest('Choose daily, weekly or monthly')
}

export function parseGoal(value: unknown): ParsedGoal {
  const body = asBody(value)
  const startDate = isoDate(body.startDate, 'Start date')
  const endDate = isoDate(body.endDate, 'End date')
  const length = daysBetween(startDate, endDate) + 1
  if (length < 1) badRequest('End date must be on or after the start date')
  if (length > LIMITS.goalDays) badRequest(`A goal can be at most ${LIMITS.goalDays} days long`)
  if (!Array.isArray(body.components) || body.components.length < 1 || body.components.length > LIMITS.components) {
    badRequest(`A goal needs 1 to ${LIMITS.components} components`)
  }
  const removed = Array.isArray(body.removedComponentIds) ? body.removedComponentIds : []
  return {
    name: text(body.name, 'Goal name'),
    startDate,
    endDate,
    components: withRelations(body.components.map(parseComponent)),
    removedComponentIds: removed.filter((id): id is string => typeof id === 'string').slice(0, LIMITS.components),
  }
}

export function parseEntry(value: unknown): EntryInput {
  const body = asBody(value)
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, LIMITS.note) : null
  if (!Array.isArray(body.amounts) || body.amounts.length < 1 || body.amounts.length > LIMITS.components) badRequest('Enter an amount')
  const amounts = body.amounts.map((value) => {
    const line = asBody(value)
    if (typeof line.componentId !== 'string') badRequest('Choose what you did')
    return { componentId: line.componentId, amount: positiveNumber(line.amount, 'Amount', LIMITS.amount) }
  })
  if (new Set(amounts.map((line) => line.componentId)).size !== amounts.length) badRequest('Enter each activity once')
  return {
    amounts,
    occurredAt: timestamp(body.occurredAt, 'Time'),
    note,
  }
}

export function parseComment(value: unknown): string {
  return text(asBody(value).body, 'Comment', LIMITS.comment)
}

const MINUTES_PER_DAY = 1440
export const ALL_DAYS_MASK = 127

function integerIn(value: unknown, field: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) badRequest(`${field} is not valid`)
  return value
}

export type SettingsChange = { timezone: string; columns: [column: string, value: number | string][] }

export function parseSettingsChange(value: unknown): SettingsChange {
  const body = asBody(value)
  const timezone = timeZoneOrUtc(body.timezone)
  const columns: SettingsChange['columns'] = []
  const flag = (key: string) => {
    if (key in body) columns.push([key, body[key] === true ? 1 : 0])
  }
  flag('reminders')
  flag('contributions')
  flag('comments')
  if ('reminderMinute' in body) columns.push(['reminder_minute', integerIn(body.reminderMinute, 'Reminder time', MINUTES_PER_DAY - 1)])
  if ('reminderDays' in body) columns.push(['reminder_days', integerIn(body.reminderDays, 'Reminder days', ALL_DAYS_MASK)])
  if (['reminders', 'reminderMinute', 'reminderDays'].some((key) => key in body)) columns.push(['timezone', timezone])
  return { timezone, columns }
}

const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com']

function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
}

// Base64url, as browsers send them: a 65-byte uncompressed P-256 point, which starts with 0x04, and a 16-byte secret.
const P256DH_KEY = /^B[\w-]{86}=?$/
const AUTH_SECRET = /^[\w-]{22}(==)?$/
const isMatch = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value)

export function parseSubscription(value: unknown): PushSubscriptionInput & { timezone: string } {
  const body = asBody(value)
  const keys = asBody(body.keys)
  if (!isPushEndpoint(body.endpoint)) badRequest('Push endpoint is not valid')
  if (!isMatch(keys.p256dh, P256DH_KEY) || !isMatch(keys.auth, AUTH_SECRET)) badRequest('Push keys are not valid')
  return { endpoint: body.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, timezone: timeZoneOrUtc(body.timezone) }
}

export function parseEndpoint(value: unknown): string {
  const endpoint = asBody(value).endpoint
  if (typeof endpoint !== 'string') badRequest('Push endpoint is not valid')
  return endpoint
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMAIL_MAX = 254
const LOGIN_CODE_PATTERN = new RegExp(`^\\d{${LIMITS.loginCode}}$`)

function email(value: unknown): string {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (normalized.length > EMAIL_MAX || !EMAIL_PATTERN.test(normalized)) badRequest('Enter a valid email address')
  return normalized
}

export function parseEmailStart(value: unknown): { email: string; token: string | null } {
  const body = asBody(value)
  return { email: email(body.email), token: typeof body.token === 'string' ? body.token : null }
}

export function parseEmailCode(value: unknown): { email: string; code: string } {
  const body = asBody(value)
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  if (!LOGIN_CODE_PATTERN.test(code)) badRequest('Enter the 6-digit code')
  return { email: email(body.email), code }
}

export function parseProfile(value: unknown): string {
  return text(asBody(value).name, 'Name')
}
