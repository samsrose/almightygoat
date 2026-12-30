// Runs Colyseus and the web app on one Bun port.
//
// The stock Bun transport upgrades WebSockets on any path and adds permissive CORS headers to
// every response. Here Colyseus only sees requests under COLYSEUS_PATH; everything else goes to
// the web app untouched.

import { BunWebSockets, type TransportOptions } from '@colyseus/bun-websockets'
import type { Router } from '@colyseus/core'
import type { Server } from 'bun'
import { COLYSEUS_PATH } from '../net/colyseus-path'

type SocketData = Parameters<BunWebSockets['onConnection']>[0]['data']

export interface GameTransportOptions extends Omit<TransportOptions, 'beforeUpgrade'> {
  /** Answers every request outside COLYSEUS_PATH. */
  fallback: (request: Request) => Response | Promise<Response>
  /** Whether a browser page may use the rooms. Checked for matchmaking and for sockets. */
  isAllowedOrigin: (request: Request) => boolean
}

export class GameTransport extends BunWebSockets {
  private readonly fallback: GameTransportOptions['fallback']
  private readonly isAllowedOrigin: GameTransportOptions['isAllowedOrigin']
  private readonly socketOptions: Omit<TransportOptions, 'beforeUpgrade'>
  private roomRouter: Router | undefined
  private httpServer: Server<SocketData> | undefined

  constructor({ fallback, isAllowedOrigin, ...socketOptions }: GameTransportOptions) {
    super(socketOptions)
    this.fallback = fallback
    this.isAllowedOrigin = isAllowedOrigin
    this.socketOptions = { maxPayloadLength: 4 * 1024, ...socketOptions }
  }

  get port(): number | undefined {
    return this.httpServer?.port
  }

  override bindRouter(router: Router): void {
    this.roomRouter = router
  }

  override listen(
    port: number,
    hostname?: string,
    _backlog?: number,
    onListening?: () => void,
  ): this {
    this.httpServer = Bun.serve<SocketData>({
      port,
      hostname,
      idleTimeout: 60,
      fetch: (request, server) => {
        const url = new URL(request.url)
        return url.pathname.startsWith(`${COLYSEUS_PATH}/`)
          ? this.handleRoomRequest(request, url, server)
          : this.fallback(request)
      },
      websocket: {
        ...this.socketOptions,
        open: (socket) => this.onConnection(socket),
        message: (socket, message) => {
          this.clientWrappers.get(socket)?.emit('message', Buffer.from(message))
        },
        close: (socket, code) => {
          const index = this.clients.indexOf(socket)
          if (index >= 0) this.clients.splice(index, 1)
          const wrapper = this.clientWrappers.get(socket)
          this.clientWrappers.delete(socket)
          wrapper?.emit('close', code)
        },
      },
    })
    onListening?.()
    return this
  }

  override shutdown(): void {
    void this.httpServer?.stop(true)
  }

  private async handleRoomRequest(
    request: Request,
    url: URL,
    server: Server<SocketData>,
  ): Promise<Response | undefined> {
    if (!this.isAllowedOrigin(request)) return new Response('Forbidden', { status: 403 })

    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const upgraded = server.upgrade(request, {
        data: {
          url: url.pathname,
          searchParams: url.searchParams,
          headers: request.headers,
          remoteAddress: server.requestIP(request)?.address ?? 'unknown',
        },
      })
      return upgraded ? undefined : new Response('Upgrade failed', { status: 400 })
    }

    url.pathname = url.pathname.slice(COLYSEUS_PATH.length)
    if (!this.roomRouter?.findRoute(request.method, url.pathname)) {
      return new Response('Not found', { status: 404 })
    }
    return this.roomRouter.handler(new Request(url, request))
  }
}
