import { DurableObject } from 'cloudflare:workers'
import { LIVE_PING, LIVE_PONG, type LiveEvent } from '../shared/live'

/** Far more tabs and devices than anyone has open at once. */
const MAX_SOCKETS_PER_MEMBER = 20

/**
 * One per group. It holds the group's open sockets and passes events on, and stores nothing.
 * Sockets use the hibernation API: an idle group costs nothing while its members stay connected.
 */
export class GroupLive extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG))
  }

  /** Only reached through the API, which has checked that `user` is a member. */
  async fetch(request: Request): Promise<Response> {
    const params = new URL(request.url).searchParams
    const user = params.get('user')!
    if (this.ctx.getWebSockets(user).length >= MAX_SOCKETS_PER_MEMBER) return new Response(null, { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, [user])
    server.serializeAttachment(params.get('client'))
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Tells every open app except the one that made the change. */
  publish(event: LiveEvent, except?: string) {
    this.send(this.ctx.getWebSockets().filter((socket) => !except || socket.deserializeAttachment() !== except), event)
  }

  /** Disconnects someone who is no longer in the group. */
  remove(userId: string) {
    const sockets = this.ctx.getWebSockets(userId)
    // Said outright, because a browser can take a while to report that the server closed a connection.
    this.send(sockets, { type: 'removed' })
    for (const socket of sockets) socket.close(1000)
  }

  private send(sockets: WebSocket[], event: LiveEvent) {
    const message = JSON.stringify(event)
    for (const socket of sockets) {
      try {
        socket.send(message)
      } catch {
        // Already closing. The app catches up when it reconnects.
      }
    }
  }

  webSocketClose(socket: WebSocket) {
    socket.close()
  }
}
