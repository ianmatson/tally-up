import { LIVE_CLIENT_HEADER } from '$shared/live'

/** Names this open app, so the live updates it causes are not sent back to it. */
export const LIVE_CLIENT = Math.random().toString(36).slice(2) + Date.now().toString(36)

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function api<T = void>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const json = options.body !== undefined && !(options.body instanceof Blob)
  const response = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers: { ...(json && { 'content-type': 'application/json' }), ...(options.method && { [LIVE_CLIENT_HEADER]: LIVE_CLIENT }) },
    body: json ? JSON.stringify(options.body) : (options.body as Blob | undefined),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(response.status, data?.error ?? 'Something went wrong')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

export const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404

export const createGroup = (name: string) =>
  api<{ id: string }>('/groups', { method: 'POST', body: { name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } })
