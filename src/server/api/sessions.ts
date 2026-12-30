// Player sessions: Discord accounts (`discord:<id>`) and guests (`guest:<id>`).
// Each session is a random Bearer token, stored by its SHA-256 hash and bound to this site's origin.

import type { GameDatabase } from '../database'

const MAX_TOKEN_BYTES = 4096
const DEFAULT_SESSION_TTL_MS = 7 * 86_400_000

/** A Discord user verified by the caller against Discord's `/users/@me`. */
export interface VerifiedDiscordUser {
  id: string
  username: string
  globalName?: string | null
  /** Server profile nickname in the guild the Activity (or install) came from. */
  guildNick?: string | null
  avatarUrl?: string | null
}

export interface GameSessionUser {
  playerId: string
  handle: string
  displayName: string
  authenticated: boolean
  origin: string
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1'
}

/**
 * Resolves the single authoritative origin for THIS game site.
 *
 * - Production: uses `env.APP_ORIGIN`, which must be HTTPS.
 * - Local dev: without `APP_ORIGIN`, accepts loopback HTTP origins (`localhost`, `127.0.0.1`, `[::1]`).
 * - Any other host fails closed (`null`).
 */
export function resolveExpectedOrigin(
  request: Request,
  env?: { APP_ORIGIN?: string },
): string | null {
  let reqUrl: URL
  try {
    reqUrl = new URL(request.url)
  } catch {
    return null
  }

  const configured = env?.APP_ORIGIN?.trim()
  if (configured) {
    try {
      const parsed = new URL(configured)
      if (parsed.username || parsed.password) return null
      if (parsed.protocol === 'https:') return parsed.origin
      if (parsed.protocol === 'http:' && isLoopbackHostname(parsed.hostname)) {
        return parsed.origin
      }
      return null
    } catch {
      return null
    }
  }

  if (reqUrl.protocol === 'http:' && isLoopbackHostname(reqUrl.hostname)) {
    return reqUrl.origin
  }
  return null
}

/**
 * Strict same-origin check for mutating `/api/*` requests.
 * Fails closed when `expectedOrigin` is null, rejects cross-site `Sec-Fetch-Site`,
 * and requires any `Origin` or `Referer` header to match `expectedOrigin` exactly.
 */
export function isSameOriginWrite(
  request: Request,
  expectedOrigin: string | null,
): boolean {
  if (!expectedOrigin) return false

  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase()
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false
  }

  const originHeader = request.headers.get('origin')
  if (originHeader !== null) {
    return originHeader === expectedOrigin
  }

  const referer = request.headers.get('referer')
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin
    } catch {
      return false
    }
  }

  // Non-browser callers (unit tests / server fetches) omit Origin and Referer.
  return true
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization')
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null
  const token = auth.slice(7).trim()
  if (!token || token.length > MAX_TOKEN_BYTES) return null
  return token
}

function sanitizePlayerHandle(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 24)
  return cleaned.length >= 2 ? cleaned : fallback
}

function sanitizeDisplayName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 32)
  return cleaned.length >= 1 ? cleaned : fallback
}

async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value)
  const buf = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  buf.set(encoded)
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function createOpaqueSessionToken(): Promise<{
  token: string
  tokenHash: string
}> {
  const bytes = new Uint8Array(new ArrayBuffer(32))
  crypto.getRandomValues(bytes)
  const token = `fbs_${toBase64Url(bytes)}`
  const tokenHash = await sha256Hex(token)
  return { token, tokenHash }
}

export type IssueSessionResult =
  | { ok: true; token: string; user: GameSessionUser }
  | { ok: false; status: 403; error: string }

interface StoredSessionRow {
  token_hash: string
  player_id: string
  handle: string
  display_name: string
  authenticated: number
  origin: string
  expires_at: number
}

/**
 * Per-site opaque session store kept in SQLite (`fb_game_sessions`).
 */
export function createGameSessionStore(config?: {
  ttlMs?: number
  guestPrefix?: string
  nowMs?: () => number
}) {
  const ttlMs = config?.ttlMs ?? DEFAULT_SESSION_TTL_MS
  const guestPrefix = config?.guestPrefix ?? 'player'

  async function saveSession(row: StoredSessionRow, db: GameDatabase): Promise<void> {
    await db
      .prepare(
        'INSERT OR REPLACE INTO fb_game_sessions (token_hash, player_id, handle, display_name, authenticated, origin, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        row.token_hash,
        row.player_id,
        row.handle,
        row.display_name,
        row.authenticated,
        row.origin,
        row.expires_at,
      )
      .run()
  }

  async function lookupSession(
    tokenHash: string,
    expectedOrigin: string,
    nowMs: number,
    db: GameDatabase,
  ): Promise<GameSessionUser | null> {
    const row = await db
      .prepare(
        'SELECT token_hash, player_id, handle, display_name, authenticated, origin, expires_at FROM fb_game_sessions WHERE token_hash = ? AND origin = ? AND expires_at > ?',
      )
      .bind(tokenHash, expectedOrigin, nowMs)
      .first<StoredSessionRow>()
    // Only Discord accounts and guests; sessions from the retired Community sign-in are ignored.
    if (!row || !(row.player_id.startsWith('discord:') || row.player_id.startsWith('guest:'))) return null
    return {
      playerId: row.player_id,
      handle: row.handle,
      displayName: row.display_name,
      authenticated: row.authenticated === 1,
      origin: row.origin,
    }
  }

  return {
    async authenticateRequest(
      request: Request,
      expectedOrigin: string | null,
      db: GameDatabase,
    ): Promise<GameSessionUser | null> {
      if (!expectedOrigin) return null
      const bearer = extractBearerToken(request)
      if (!bearer) return null
      const nowMs = config?.nowMs?.() ?? Date.now()
      return lookupSession(await sha256Hex(bearer), expectedOrigin, nowMs, db)
    },

    async issueSession(
      input: {
        /**
         * A Discord user verified through Discord's `/users/@me`. The player id, handle and
         * display name come from Discord; the Discord name is the game name.
         */
        discord?: VerifiedDiscordUser | null
        handle?: string | null
        displayName?: string | null
        /**
         * The player behind a still-valid session token on this request. Without a Discord
         * sign-in, the new session keeps this player id (a guest may rename; a Discord
         * player keeps the name Discord gave them).
         */
        renew?: Omit<GameSessionUser, 'origin'> | null
      },
      expectedOrigin: string | null,
      db: GameDatabase,
    ): Promise<IssueSessionResult> {
      if (!expectedOrigin) {
        return { ok: false, status: 403, error: 'Untrusted site origin.' }
      }

      const nowMs = config?.nowMs?.() ?? Date.now()

      let user: GameSessionUser
      if (input.discord) {
        // Discord: one player per Discord user. The game name is the server profile
        // nickname when Discord has one, then the account display name, then the username.
        const d = input.discord
        const handle = sanitizePlayerHandle(d.username.toLowerCase(), `discord_${d.id.slice(-4)}`)
        const displayName = sanitizeDisplayName(d.guildNick || d.globalName || d.username, handle)
        user = {
          playerId: `discord:${d.id}`,
          handle,
          displayName,
          authenticated: true,
          origin: expectedOrigin,
        }
      } else if (input.renew) {
        const prev = input.renew
        user = prev.authenticated
          ? { ...prev, origin: expectedOrigin }
          : {
              playerId: prev.playerId,
              handle: sanitizePlayerHandle(input.handle, prev.handle),
              displayName: sanitizeDisplayName(input.displayName, prev.displayName),
              authenticated: false,
              origin: expectedOrigin,
            }
      } else {
        const idBytes = new Uint8Array(new ArrayBuffer(12))
        crypto.getRandomValues(idBytes)
        const suffix = toBase64Url(idBytes)
        const shortTag = suffix.slice(0, 4).toLowerCase()
        const fallbackHandle = `${guestPrefix}_${shortTag}`
        const handle = sanitizePlayerHandle(input.handle, fallbackHandle)
        const displayName = sanitizeDisplayName(input.displayName, handle)
        user = {
          playerId: `guest:${suffix}`,
          handle,
          displayName,
          authenticated: false,
          origin: expectedOrigin,
        }
      }

      const { token, tokenHash } = await createOpaqueSessionToken()
      await saveSession(
        {
          token_hash: tokenHash,
          player_id: user.playerId,
          handle: user.handle,
          display_name: user.displayName,
          authenticated: user.authenticated ? 1 : 0,
          origin: expectedOrigin,
          expires_at: nowMs + ttlMs,
        },
        db,
      )
      return { ok: true, token, user }
    },
  }
}
