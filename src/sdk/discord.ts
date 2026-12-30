// Discord Embedded App SDK bridge.
// Connects only when the game runs inside a Discord Activity (Discord adds a `frame_id` query param).
// Outside Discord every call returns null and the game keeps its website Discord or guest identity.
import type { DiscordSDK } from '@discord/embedded-app-sdk'
import { discordClientId } from '../config'

export interface DiscordIdentity {
  /** Discord user id. */
  id: string
  /** Name shown in the game (Discord global name or username). */
  name: string
  /** Lowercase handle for chat and scores. */
  handle: string
  avatarUrl: string | null
  /** The voice/text channel the Activity was opened in. */
  channelId: string | null
  /** The server the Activity was opened in, when Discord launched it from a guild. */
  guildId: string | null
  /** OAuth access token: the game server checks it with Discord before making a session. */
  accessToken: string
}

export interface DiscordSignInLimits {
  /** Each automatic stretch: loading the SDK until READY, then the token swap and authenticate. */
  automaticMs: number
  /**
   * The permission popup, which waits for the player. Declining it answers at once; this only
   * stops the title screen from waiting forever if Discord never replies.
   */
  permissionMs: number
}

/** How long each part of the sign-in may take before the game falls back to a guest. */
const SIGN_IN_LIMITS: DiscordSignInLimits = {
  automaticMs: 12_000,
  permissionMs: 5 * 60_000,
}

/** True when the page is loaded inside Discord (the SDK adds `frame_id` to the URL). */
export function isInDiscordActivity(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).has('frame_id')
}

/**
 * Reads the session token that /api/discord/callback returns in the URL fragment
 * (`#discord_session=...`) and removes it from the address bar. Returns null when absent.
 */
export function takeDiscordSessionToken(): string | null {
  if (typeof window === 'undefined' || !window.location.hash) return null
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const token = hash.get('discord_session')
  if (!token) return null
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  } catch {
    // History API blocked (rare): the token still gets adopted; most browsers allow this.
  }
  return /^fbs_[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null
}

/** A room code derived from the Discord channel, so friends in one voice channel share a world. */
export function discordRoomCode(channelId: string | null | undefined): string | null {
  if (!channelId) return null
  const digits = channelId.replace(/\D/g, '')
  if (digits.length < 4) return null
  return digits.slice(-6).toUpperCase()
}

let connectPromise: Promise<DiscordIdentity | null> | null = null

/** Rejects when the promise does not settle in time, which ends the sign-in at that step. */
function withTimeout<T>(promise: Promise<T>, ms: number, step: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Discord ${step} timed out.`)), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

async function openDiscordSdk(clientId: string): Promise<DiscordSDK> {
  const { DiscordSDK: SDK } = await import('@discord/embedded-app-sdk')
  const sdk: DiscordSDK = new SDK(clientId)
  await sdk.ready()
  return sdk
}

/** Swaps the code on the server (the client secret stays there) and authenticates with Discord. */
async function authenticateWithCode(sdk: DiscordSDK, code: string) {
  const res = await fetch('/api/discord/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!res.ok) throw new Error(`Discord token swap failed (${res.status}).`)
  const body = (await res.json()) as { access_token?: string }
  if (!body.access_token) throw new Error('Discord token swap returned no token.')
  const auth = await sdk.commands.authenticate({ access_token: body.access_token })
  return { accessToken: body.access_token, user: auth.user }
}

/** Runs the Activity sign-in. Resolves to null on any failure or when a step takes too long. */
export async function signInToDiscord(
  clientId: string,
  limits: DiscordSignInLimits = SIGN_IN_LIMITS,
): Promise<DiscordIdentity | null> {
  try {
    const sdk = await withTimeout(openDiscordSdk(clientId), limits.automaticMs, 'handshake')

    // The first time, Discord shows a permission popup here and waits for the player.
    const authorize = (scope: Array<'identify' | 'guilds.members.read'>) =>
      withTimeout(
        sdk.commands.authorize({
          client_id: clientId,
          response_type: 'code',
          state: '',
          prompt: 'none',
          scope,
        }),
        limits.permissionMs,
        'permission popup',
      )
    let code: string
    try {
      ;({ code } = await authorize(['identify', 'guilds.members.read']))
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (/denied|timed out/i.test(message)) throw err
      ;({ code } = await authorize(['identify']))
    }

    const { accessToken, user } = await withTimeout(
      authenticateWithCode(sdk, code),
      limits.automaticMs,
      'authentication',
    )
    const rawName = (user.global_name || user.username || '').trim()
    const name = (rawName || `Goat_${user.id.slice(-4)}`).slice(0, 32)
    const handle =
      user.username
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18) || `discord_${user.id.slice(-4)}`
    const avatarUrl = user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
      : null

    return {
      id: user.id,
      name,
      handle,
      avatarUrl,
      channelId: sdk.channelId ?? null,
      guildId: sdk.guildId ?? null,
      accessToken,
    }
  } catch {
    return null
  }
}

/**
 * Connects to Discord, signs the player in and returns who they are.
 * Resolves to null outside Discord, when VITE_DISCORD_CLIENT_ID is missing, on any failure,
 * or when a step passes its limit in SIGN_IN_LIMITS (the permission popup gets much longer).
 * Set the Client ID in `.env` (see `.env.example`).
 */
export function connectDiscord(): Promise<DiscordIdentity | null> {
  if (connectPromise) return connectPromise
  connectPromise = (async () => {
    if (!isInDiscordActivity()) return null
    const clientId = discordClientId()
    if (!clientId) return null
    return signInToDiscord(clientId)
  })()
  return connectPromise
}
