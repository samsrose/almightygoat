// Discord HTTP interactions used to launch the Activity from inside Discord.
// Docs: https://docs.discord.com/developers/interactions/application-commands
//
// Every interaction request is signed by Discord with Ed25519 over
// X-Signature-Timestamp + raw body; the app's public key comes from the
// Developer Portal (General Information -> Public Key).
import { DISCORD_ENTRY_POINT_COMMAND, DISCORD_LAUNCH_COMMAND } from '../../discord/commands'

export {
  DISCORD_COMMAND_TYPE,
  DISCORD_ENTRY_POINT_COMMAND,
  DISCORD_ENTRY_POINT_HANDLER,
  DISCORD_LAUNCH_COMMAND,
} from '../../discord/commands'

// Interaction types and callback types from the Discord docs.
const INTERACTION_PING = 1
const INTERACTION_APPLICATION_COMMAND = 2
const CALLBACK_PONG = 1
const CALLBACK_CHANNEL_MESSAGE_WITH_SOURCE = 4
const CALLBACK_LAUNCH_ACTIVITY = 12
const MESSAGE_FLAG_EPHEMERAL = 64

const textEncoder = new TextEncoder()

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

/**
 * Checks the Ed25519 signature Discord puts on each interaction request.
 * Discord expects HTTP 401 when this returns false.
 */
export async function verifyDiscordInteractionSignature(options: {
  publicKeyHex: string
  signatureHex: string
  timestamp: string
  body: string
}): Promise<boolean> {
  if (!options.timestamp) return false
  const publicKey = hexToBytes(options.publicKeyHex.trim())
  const signature = hexToBytes(options.signatureHex.trim())
  // Raw Ed25519 keys are 32 bytes; signatures are 64 bytes.
  if (!publicKey || publicKey.length !== 32 || !signature || signature.length !== 64) return false
  try {
    const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify'])
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      signature,
      textEncoder.encode(`${options.timestamp}${options.body}`),
    )
  } catch {
    return false
  }
}

export interface DiscordInteractionAnswer {
  status: number
  body: Record<string, unknown>
}

/**
 * Turns a verified interaction into an HTTP response body.
 * - PING -> PONG (type 1), which the Developer Portal sends to test the endpoint.
 * - Entry Point command or /goat -> LAUNCH_ACTIVITY (type 12): opens the Activity in that channel.
 */
export function answerDiscordInteraction(payload: unknown): DiscordInteractionAnswer {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 400, body: { error: 'Invalid interaction.' } }
  }
  const interaction = payload as { type?: unknown; data?: unknown }

  if (interaction.type === INTERACTION_PING) {
    return { status: 200, body: { type: CALLBACK_PONG } }
  }

  if (interaction.type === INTERACTION_APPLICATION_COMMAND) {
    const data =
      interaction.data && typeof interaction.data === 'object'
        ? (interaction.data as Record<string, unknown>)
        : {}
    const name = typeof data.name === 'string' ? data.name : ''
    const commandType = typeof data.type === 'number' ? data.type : 0
    if (name === DISCORD_LAUNCH_COMMAND.name || commandType === DISCORD_ENTRY_POINT_COMMAND.type) {
      return { status: 200, body: { type: CALLBACK_LAUNCH_ACTIVITY } }
    }
    return {
      status: 200,
      body: {
        type: CALLBACK_CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          content: `Use /${DISCORD_LAUNCH_COMMAND.name} to launch Adventures of the Almighty.`,
          flags: MESSAGE_FLAG_EPHEMERAL,
          allowed_mentions: { parse: [] },
        },
      },
    }
  }

  return { status: 400, body: { error: 'Unsupported interaction.' } }
}
