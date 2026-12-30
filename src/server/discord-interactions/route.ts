// HTTP endpoint Discord calls for every interaction. It trusts only Discord's
// signature and uses no player session, Origin header or OAuth login.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { dispatchInteraction, type InteractionLogger } from './dispatch'
import { createGameInteractions } from './handlers'
import type { InteractionRegistry } from './registry'
import { verifyDiscordInteractionSignature } from './signature'

export const DISCORD_INTERACTIONS_PATH = '/api/discord/interactions'

// Discord adds resolved users, roles and channels to interaction payloads.
const MAX_INTERACTION_BYTES = 262_144

const textDecoder = new TextDecoder()

export interface DiscordInteractionsOptions {
  /** App Public Key (hex) from the Developer Portal. */
  publicKey?: string
  registry?: InteractionRegistry
  log?: InteractionLogger
  handlerTimeoutMs?: number
}

function json(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}

function error(message: string, status: number): Response {
  return json(JSON.stringify({ error: message }), status)
}

/** Mount the returned app at DISCORD_INTERACTIONS_PATH. */
export function createDiscordInteractionsRoute(options: DiscordInteractionsOptions): Hono {
  const publicKey = options.publicKey?.trim()
  const dispatch = {
    registry: options.registry ?? createGameInteractions(),
    log: options.log,
    handlerTimeoutMs: options.handlerTimeoutMs,
  }

  const route = new Hono()
  route.post(
    '/',
    bodyLimit({ maxSize: MAX_INTERACTION_BYTES, onError: () => error('Interaction too large.', 413) }),
    async (c) => {
      if (!publicKey) return error('Discord interactions are not configured.', 503)
      const body = new Uint8Array(await c.req.arrayBuffer())
      const valid = await verifyDiscordInteractionSignature({
        publicKeyHex: publicKey,
        signatureHex: c.req.header('x-signature-ed25519') ?? '',
        timestamp: c.req.header('x-signature-timestamp') ?? '',
        body,
      })
      if (!valid) {
        return new Response('invalid request signature', {
          status: 401,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
        })
      }

      let payload: unknown
      try {
        payload = JSON.parse(textDecoder.decode(body))
      } catch {
        return error('Invalid JSON.', 400)
      }
      const result = await dispatchInteraction(payload, dispatch)
      return json(result.body, result.status)
    },
  )
  return route
}
