// The whole game on one port: website and API (Hono), and shared worlds (Colyseus).

import { type AuthContext, defineRoom, defineServer } from '@colyseus/core'
import { WORLD_ROOM } from '../net/room-protocol'
import { createApi, isAllowedPage, type ServerEnv, type SessionPlayer } from './api/index'
import { createGameSessionStore, resolveExpectedOrigin } from './api/sessions'
import { GameTransport } from './colyseus-transport'
import { RealmPresence } from './realm-presence'
import { createWorldRoom } from './world-room'
import { WorldStore } from './world-store'

export interface GameServerOptions {
  env: ServerEnv
  port: number
  hostname?: string
}

function createAuthenticator(env: ServerEnv) {
  const sessions = createGameSessionStore({ guestPrefix: 'crafter' })
  return async (token: string, context: AuthContext): Promise<SessionPlayer | null> => {
    const headers = new Headers(context.headers)
    const request = new Request(`http://${headers.get('host') ?? 'localhost'}/`, {
      headers: { authorization: `Bearer ${token}` },
    })
    const user = await sessions.authenticateRequest(request, resolveExpectedOrigin(request, env), env.db)
    if (!user) return null
    const { playerId, handle, displayName, authenticated } = user
    return { playerId, handle, displayName, authenticated }
  }
}

/** Starts listening. `stop` closes every world after saving it. */
export async function startGameServer({ env, port, hostname = '0.0.0.0' }: GameServerOptions) {
  const realms = new RealmPresence()
  const api = createApi({ ...env, realms })
  const transport = new GameTransport({
    fallback: (request) => api.fetch(request),
    isAllowedOrigin: (request) => isAllowedPage(request, env),
  })
  const WorldRoom = createWorldRoom({
    store: new WorldStore(env.db),
    authenticate: createAuthenticator(env),
    realms,
  })
  const server = defineServer({
    rooms: { [WORLD_ROOM]: defineRoom(WorldRoom).filterBy(['worldId', 'mode']) },
    greet: false,
    transport,
  })
  await server.listen(port, hostname)
  return {
    port: transport.port ?? port,
    stop: () => server.gracefullyShutdown(false),
  }
}
