import { expect, it } from 'vitest'
import worker from '../worker/index'

const env = { ASSETS: { fetch: async () => new Response('page') } } as unknown as Env
const get = (url: string) => (worker.fetch as (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>)(new Request(url), env, { waitUntil() {} } as unknown as ExecutionContext)

it('moves plain HTTP and the old host to HTTPS, keeping the page', async () => {
  for (const url of ['http://tally.ianm.app/g/abc?x=1', 'https://tally-up.example.workers.dev/g/abc?x=1']) {
    const response = await get(url)
    expect([response.status, response.headers.get('location')]).toEqual([301, 'https://tally.ianm.app/g/abc?x=1'])
  }
})

it('serves HTTPS and local development directly, with security headers', async () => {
  for (const url of ['https://tally.ianm.app/', 'http://localhost:5173/']) {
    const response = await get(url)
    expect(response.status).toBe(200)
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  }
})
