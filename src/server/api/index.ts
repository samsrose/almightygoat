import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { checkBoardValue, isBoardId, LEADERBOARD_LIMIT, type BoardId } from '../../game/leaderboards'
import { normalizeProfile, SLOT_RE } from '../../game/profile'
import { PUBLIC_REALMS } from '../../game/realms'
import { isPrivateSlot } from '../../game/save'
import type { SharedMode } from '../../net/room-protocol'
import type { GameDatabase, SqlStatement } from '../database'
import type { RealmPresence } from '../realm-presence'
import { mergeGuestIntoAccount } from './merge-guest'
import {
  mergeStoredProfile,
  readWorldSave,
  recordBest,
  scoreOwner,
  writeWorldSave,
} from './player-records'
import { createDiscordInteractionsRoute, DISCORD_INTERACTIONS_PATH } from '../discord-interactions'
import { createGameSessionStore, isSameOriginWrite, resolveExpectedOrigin } from './sessions'

/** Serves the built website for any path the API does not handle. */
export type ServeSite = (request: Request) => Promise<Response>

export interface ServerEnv {
  db: GameDatabase
  serveSite: ServeSite
  APP_ORIGIN?: string
  ADMIN_METRICS_SECRET?: string
  /** Discord application id; set together with DISCORD_CLIENT_SECRET to enable Discord Activity login. */
  DISCORD_CLIENT_ID?: string
  DISCORD_CLIENT_SECRET?: string
  /** Bot token; the Bun server uses it at startup to register the App Launcher entry point and /goat. */
  DISCORD_BOT_TOKEN?: string
  /** App Public Key (hex) from the Developer Portal; verifies signed /api/discord/interactions requests. */
  DISCORD_PUBLIC_KEY?: string
  /** Live public-realm player counts. Absent in API-only tests, which then report empty realms. */
  realms?: RealmPresence
}

export interface SessionPlayer {
  playerId: string
  handle: string
  displayName: string
  authenticated: boolean
}

type AppContext = {
  Variables: { player: SessionPlayer | null }
}

// Discord Activities embed the game from https://<client id>.discordsays.com inside discord.com.
const CSP_FRAME_ANCESTORS = "frame-ancestors 'self' https://discord.com https://*.discordsays.com"

/** The Discord Activity origin when the request comes through this app's Discord proxy, else null. */
function discordActivityOrigin(request: Request, clientId: string | undefined): string | null {
  const id = clientId?.trim()
  const origin = request.headers.get('origin')
  if (!id || !origin) return null
  try {
    const url = new URL(origin)
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    return url.hostname === `${id}.discordsays.com` ? url.origin : null
  } catch {
    return null
  }
}

interface DiscordProfile {
  id: string
  username: string
  globalName: string | null
  guildNick: string | null
  avatarUrl: string | null
}

const DISCORD_SNOWFLAKE = /^\d{5,32}$/

/** Receives a log-safe description of why a Discord request failed. */
type DiscordFailureReporter = (reason: string) => void

/** HTTP status plus Discord's error code. Free-text fields are left out so no credential can leak. */
async function describeDiscordRefusal(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null
  const error = typeof body?.error === 'string' && /^[a-z_]{1,40}$/.test(body.error) ? body.error : null
  const code = typeof body?.code === 'number' && Number.isInteger(body.code) ? String(body.code) : null
  const detail = error ?? code
  return detail ? `HTTP ${res.status} ${detail}` : `HTTP ${res.status}`
}

function describeDiscordException(err: unknown): string {
  const name = err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : 'Error'
  return `request failed (${name})`
}

/** Asks Discord who owns an Activity access token. Returns null when Discord refuses it. */
async function fetchDiscordProfile(
  accessToken: string,
  fetchImpl: typeof fetch,
  onFailure?: DiscordFailureReporter,
): Promise<DiscordProfile | null> {
  const failed = (reason: string) => {
    onFailure?.(reason)
    return null
  }
  if (!accessToken || accessToken.length > 256) return failed('unusable access token')
  try {
    const res = await fetchImpl('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return onFailure ? failed(await describeDiscordRefusal(res)) : null
    const user = (await res.json()) as {
      id?: unknown
      username?: unknown
      global_name?: unknown
      avatar?: unknown
    }
    if (typeof user.id !== 'string' || !/^\d{5,32}$/.test(user.id)) return failed('invalid profile')
    if (typeof user.username !== 'string' || !user.username.trim()) return failed('invalid profile')
    const globalName =
      typeof user.global_name === 'string' && user.global_name.trim()
        ? user.global_name.trim()
        : null
    const avatarUrl =
      typeof user.avatar === 'string' && /^[A-Za-z0-9_]+$/.test(user.avatar)
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
        : null
    return { id: user.id, username: user.username, globalName, guildNick: null, avatarUrl }
  } catch (err) {
    return failed(describeDiscordException(err))
  }
}

function readDiscordNick(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Reads the player's server profile nickname. A missing nick is not a sign-in failure. */
async function fetchDiscordGuildNick(opts: {
  guildId: string
  userId: string
  accessToken: string
  botToken?: string
  fetchImpl: typeof fetch
}): Promise<string | null> {
  if (!DISCORD_SNOWFLAKE.test(opts.guildId) || !DISCORD_SNOWFLAKE.test(opts.userId)) return null
  const readNick = async (url: string, authorization: string) => {
    try {
      const res = await opts.fetchImpl(url, {
        headers: { Authorization: authorization },
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) return null
      const member = (await res.json()) as { nick?: unknown }
      return readDiscordNick(member.nick)
    } catch {
      return null
    }
  }
  const fromUser = await readNick(
    `https://discord.com/api/users/@me/guilds/${opts.guildId}/member`,
    `Bearer ${opts.accessToken}`,
  )
  if (fromUser) return fromUser
  const botToken = opts.botToken?.trim()
  if (!botToken) return null
  return readNick(
    `https://discord.com/api/guilds/${opts.guildId}/members/${opts.userId}`,
    `Bot ${botToken}`,
  )
}

async function withGuildProfile(
  profile: DiscordProfile,
  opts: {
    guildId?: string | null
    accessToken: string
    botToken?: string
    fetchImpl: typeof fetch
  },
): Promise<DiscordProfile> {
  const guildId = opts.guildId?.trim() ?? ''
  if (!guildId) return profile
  const guildNick = await fetchDiscordGuildNick({
    guildId,
    userId: profile.id,
    accessToken: opts.accessToken,
    botToken: opts.botToken,
    fetchImpl: opts.fetchImpl,
  })
  return guildNick ? { ...profile, guildNick } : profile
}

const DISCORD_OAUTH_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize'
const DISCORD_OAUTH_TOKEN_URL = 'https://discord.com/api/oauth2/token'
const DISCORD_OAUTH_STATE_COOKIE = 'discord_oauth_state'
/** Short-lived marker set when a stateless callback is sent to /api/discord/login (loop guard). */
const DISCORD_OAUTH_RETRY_COOKIE = 'discord_oauth_retry'
// identify = who the player is; applications.commands = lets Discord install the app to a
// server (guild install), which is what makes the Activity available there; bot = also adds
// the app's bot user to the server's member list.
const DISCORD_OAUTH_SCOPES = 'identify guilds.members.read applications.commands bot'

function randomOAuthState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Swaps a Discord OAuth code for an access token (client secret stays on the server). */
async function exchangeDiscordCode(opts: {
  clientId: string
  clientSecret: string
  code: string
  redirectUri?: string
  fetchImpl: typeof fetch
  onFailure?: DiscordFailureReporter
}): Promise<{ accessToken: string; guildId: string | null } | null> {
  const failed = (reason: string) => {
    opts.onFailure?.(reason)
    return null
  }
  try {
    const res = await opts.fetchImpl(DISCORD_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: opts.clientId,
        client_secret: opts.clientSecret,
        grant_type: 'authorization_code',
        code: opts.code,
        ...(opts.redirectUri ? { redirect_uri: opts.redirectUri } : {}),
      }).toString(),
    })
    if (!res.ok) return failed(await describeDiscordRefusal(res))
    const data = (await res.json().catch(() => null)) as {
      access_token?: unknown
      guild?: { id?: unknown }
    } | null
    if (typeof data?.access_token !== 'string' || !data.access_token) {
      return failed('no access token in response')
    }
    const guildId =
      typeof data.guild?.id === 'string' && DISCORD_SNOWFLAKE.test(data.guild.id) ? data.guild.id : null
    return { accessToken: data.access_token, guildId }
  } catch (err) {
    return failed(describeDiscordException(err))
  }
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(eq + 1).trim())
    } catch {
      return null
    }
  }
  return null
}

/** Cookie attributes for the OAuth cookies (all live under /api/discord). */
function oauthCookieAttrs(origin: string | null, maxAgeSec: number): string {
  const secure = origin?.startsWith('https://') ? '; Secure' : ''
  return `Path=/api/discord; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`
}

/** Small self-contained page for the browser redirect flow (errors and setup hints). */
function oauthMessagePage(page: {
  title: string
  message: string
  origin: string | null
  status: number
  /** Set-Cookie headers to send (for example to clear the sign-in cookie). */
  cookies?: string[]
  /** Show a "Try Discord sign-in again" link to /api/discord/login. */
  retry?: boolean
}): Response {
  const links = page.origin
    ? `${page.retry ? `<p><a href="${page.origin}/api/discord/login">Try Discord sign-in again</a></p>` : ''}<p><a href="${page.origin}/">Back to the game</a></p>`
    : ''
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${page.title}</title><style>body{font-family:system-ui,sans-serif;background:#1a0b2e;color:#f8e7ff;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}a{color:#f0abfc}main{max-width:460px;text-align:center;line-height:1.5}</style></head><body><main><h1>${page.title}</h1><p>${page.message}</p>${links}</main></body></html>`
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  for (const cookie of page.cookies ?? []) headers.append('Set-Cookie', cookie)
  return new Response(html, { status: page.status, headers })
}

/** Biggest world save the server keeps (packed tiles for a heavily built world). */
const MAX_SAVE_BYTES = 600_000
const MAX_PROFILE_BYTES = 16_384
/** Score submissions a player may make per minute, across boards. */
const SCORE_SUBMITS_PER_MINUTE = 30

function withFramingHeaders(res: Response): Response {
  const headers = new Headers(res.headers)
  headers.delete('X-Frame-Options')
  headers.set('Content-Security-Policy', CSP_FRAME_ANCESTORS)
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

/** False unless the secret is set and matches; compared as SHA-256 digests, in constant time. */
async function metricsSecretMatches(
  provided: string | null | undefined,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret || !provided) return false
  const encoder = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(secret)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!
  return diff === 0
}

/** Whether a browser page may use the game's API and rooms: this site, or its Discord Activity. */
export function isAllowedPage(request: Request, env: ServerEnv): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  return (
    origin === resolveExpectedOrigin(request, env) ||
    discordActivityOrigin(request, env.DISCORD_CLIENT_ID) !== null
  )
}

export interface CreateApiOptions {
  fetchImpl?: typeof fetch
  nowMs?: () => number
}

export function createApi(env: ServerEnv, options?: CreateApiOptions) {
  const { db } = env
  const app = new Hono<AppContext>()
  // Renewed on every visit, so a guest keeps the same player id (and their saves) between visits.
  const sessionTtlMs = 30 * 24 * 60 * 60_000
  const now = () => options?.nowMs?.() ?? Date.now()
  const scoreSubmits = new Map<string, number[]>()
  const allowScoreSubmit = (playerId: string): boolean => {
    const t = now()
    const recent = (scoreSubmits.get(playerId) ?? []).filter((at) => t - at < 60_000)
    if (recent.length >= SCORE_SUBMITS_PER_MINUTE) {
      scoreSubmits.set(playerId, recent)
      return false
    }
    recent.push(t)
    if (scoreSubmits.size > 5000) scoreSubmits.clear()
    scoreSubmits.set(playerId, recent)
    return true
  }
  const sessionStore = createGameSessionStore({
    ttlMs: sessionTtlMs,
    guestPrefix: 'crafter',
    nowMs: options?.nowMs,
  })

  // Discord Activities embed the game, so framing is governed by CSP frame-ancestors.
  app.use('*', async (c, next) => {
    await next()
    c.res = withFramingHeaders(c.res)
  })

  app.get('/healthz', (c) =>
    c.json({
      ok: true,
      gameId: 'minicraft-skyward',
      version: '1.0.0',
    }),
  )

  // Discord's interaction webhook, mounted ahead of the origin and session checks below.
  app.route(DISCORD_INTERACTIONS_PATH, createDiscordInteractionsRoute({ publicKey: env.DISCORD_PUBLIC_KEY }))

  const smallBodies = bodyLimit({
    maxSize: 32_768,
    onError: (c) => c.json({ error: 'Request too large.' }, 413),
  })
  const saveBodies = bodyLimit({
    maxSize: MAX_SAVE_BYTES + 1024,
    onError: (c) => c.json({ error: 'World save too large.' }, 413),
  })
  app.use('/api/*', (c, next) =>
    c.req.path.startsWith('/api/save/') ? saveBodies(c, next) : smallBodies(c, next),
  )

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const expectedOrigin = resolveExpectedOrigin(c.req.raw, env)
    if (
      c.req.method !== 'GET' &&
      !isSameOriginWrite(c.req.raw, expectedOrigin) &&
      !discordActivityOrigin(c.req.raw, env.DISCORD_CLIENT_ID)
    ) {
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    }

    // Authenticate exclusively via Authorization: Bearer <token> (zero cookies in cross-origin iframes!)
    const user = await sessionStore.authenticateRequest(c.req.raw, expectedOrigin, db)
    c.set(
      'player',
      user
        ? {
            playerId: user.playerId,
            handle: user.handle,
            displayName: user.displayName,
            authenticated: user.authenticated,
          }
        : null,
    )
    await next()
  })

  app.post('/api/session', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      /** Discord Activity OAuth access token: the server checks it with Discord. */
      discordAccessToken?: string
      /** Guild the Activity was opened in, used to read the server profile name. */
      discordGuildId?: string
      handle?: string
      displayName?: string
      /** The guest session this browser played under before signing in. */
      mergeGuestToken?: string
    }
    const expectedOrigin = resolveExpectedOrigin(c.req.raw, env)
    const fetchImpl = options?.fetchImpl ?? fetch
    // Discord Activity sign-in: the Discord account decides the player id, handle and
    // game name. A client cannot pick another name for a Discord session.
    let discord: DiscordProfile | null = null
    if (typeof body.discordAccessToken === 'string' && body.discordAccessToken) {
      if (!discordActivityOrigin(c.req.raw, env.DISCORD_CLIENT_ID)) {
        return c.json({ error: 'Discord login is only accepted inside the Discord Activity.' }, 403)
      }
      discord = await fetchDiscordProfile(body.discordAccessToken, fetchImpl)
      if (!discord) return c.json({ error: 'Invalid Discord access token.' }, 401)
      discord = await withGuildProfile(discord, {
        guildId: typeof body.discordGuildId === 'string' ? body.discordGuildId : null,
        accessToken: body.discordAccessToken,
        botToken: env.DISCORD_BOT_TOKEN,
        fetchImpl,
      })
    }
    // A valid session token renews the same player instead of minting a new guest each load.
    const current = c.get('player')
    const issued = await sessionStore.issueSession(
      {
        discord,
        handle: typeof body.handle === 'string' ? body.handle : undefined,
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        renew: current
          ? {
              playerId: current.playerId,
              handle: current.handle,
              displayName: current.displayName,
              authenticated: current.authenticated,
            }
          : null,
      },
      expectedOrigin,
      db,
    )
    if (!issued.ok) {
      return c.json({ error: issued.error }, issued.status)
    }

    // First signed-in play on a browser that played as a guest: bring the guest's progress along.
    let mergedGuest = false
    if (
      issued.user.authenticated &&
      expectedOrigin &&
      typeof body.mergeGuestToken === 'string' &&
      body.mergeGuestToken.startsWith('fbs_')
    ) {
      const guest = await sessionStore.authenticateRequest(
        new Request(c.req.url, { headers: { authorization: `Bearer ${body.mergeGuestToken}` } }),
        expectedOrigin,
        db,
      )
      if (guest && !guest.authenticated) {
        mergedGuest = await mergeGuestIntoAccount(db, guest.playerId, issued.user, now())
      }
    }

    if (issued.user.authenticated) {
      await db
        .prepare('UPDATE scores SET handle = ?, display_name = ? WHERE player_id = ?')
        .bind(issued.user.handle, issued.user.displayName, issued.user.playerId)
        .run()
      await db
        .prepare('UPDATE player_profiles SET handle = ?, display_name = ? WHERE player_id = ?')
        .bind(issued.user.handle, issued.user.displayName, issued.user.playerId)
        .run()
    }

    const exp = now() + sessionTtlMs
    return c.json({
      playerId: issued.user.playerId,
      handle: issued.user.handle,
      displayName: issued.user.displayName,
      authenticated: issued.user.authenticated,
      token: issued.token,
      expiresAt: exp,
      mergedGuest,
    })
  })

  // Discord OAuth2 from the website (outside the Discord Activity):
  //   GET /api/discord/login    -> Discord consent + server picker, adds the app to that server
  //   GET /api/discord/callback -> swaps the code, signs the browser in as the Discord user
  // The OAuth2 redirect URI to allow in the Discord Developer Portal is
  // <APP_ORIGIN>/api/discord/callback.
  app.get('/api/discord/login', (c) => {
    const clientId = env.DISCORD_CLIENT_ID?.trim()
    const clientSecret = env.DISCORD_CLIENT_SECRET?.trim()
    const origin = resolveExpectedOrigin(c.req.raw, env)
    if (!clientId || !clientSecret || !origin) {
      return oauthMessagePage({
        title: 'Discord login is not set up',
        message: 'Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and APP_ORIGIN on the server, then try again.',
        origin,
        status: 503,
      })
    }
    const state = randomOAuthState()
    const url = new URL(DISCORD_OAUTH_AUTHORIZE_URL)
    url.searchParams.set('client_id', clientId)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('redirect_uri', `${origin}/api/discord/callback`)
    url.searchParams.set('scope', DISCORD_OAUTH_SCOPES)
    // integration_type=0 is a guild install: the user picks a server and the app is added to it.
    url.searchParams.set('integration_type', '0')
    url.searchParams.set('prompt', 'consent')
    url.searchParams.set('state', state)
    c.header('Set-Cookie', `${DISCORD_OAUTH_STATE_COOKIE}=${state}; ${oauthCookieAttrs(origin, 600)}`)
    c.header('Cache-Control', 'no-store')
    return c.redirect(url.toString(), 302)
  })

  app.get('/api/discord/callback', async (c) => {
    const clientId = env.DISCORD_CLIENT_ID?.trim()
    const clientSecret = env.DISCORD_CLIENT_SECRET?.trim()
    const origin = resolveExpectedOrigin(c.req.raw, env)
    const clearStateCookie = `${DISCORD_OAUTH_STATE_COOKIE}=; ${oauthCookieAttrs(origin, 0)}`
    const retryCookie = `${DISCORD_OAUTH_RETRY_COOKIE}=1; ${oauthCookieAttrs(origin, 120)}`
    const clearRetryCookie = `${DISCORD_OAUTH_RETRY_COOKIE}=; ${oauthCookieAttrs(origin, 0)}`
    if (!clientId || !clientSecret || !origin) {
      return oauthMessagePage({
        title: 'Discord login is not set up',
        message: 'Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and APP_ORIGIN on the server, then try again.',
        origin,
        status: 503,
        cookies: [clearStateCookie],
      })
    }
    const fail = (
      reason: string,
      title: string,
      message: string,
      status: number,
      cookies: string[] = [clearStateCookie],
    ) => {
      console.warn(`[discord-oauth] callback: ${reason}`)
      return oauthMessagePage({ title, message, origin, status, cookies, retry: true })
    }
    const query = new URL(c.req.url).searchParams
    const rawError = (query.get('error') ?? '').trim()
    if (rawError) {
      const safeError = rawError.replace(/[^a-z0-9_]/gi, '').slice(0, 40) || 'unknown'
      return fail(
        `Discord returned error ${safeError}`,
        safeError === 'access_denied' ? 'Discord login cancelled' : 'Discord login failed',
        'Discord did not finish the sign-in. Start the sign-in again.',
        400,
      )
    }
    const code = (query.get('code') ?? '').trim()
    const state = (query.get('state') ?? '').trim()
    const cookieState = readCookie(c.req.raw, DISCORD_OAUTH_STATE_COOKIE)
    if (!state) {
      // No state means the authorize link was built outside the game (for example with the
      // Developer Portal URL tool), so this browser has no sign-in cookie. Run the proper
      // flow: /api/discord/login sets the cookie and sends the browser back to Discord.
      // A short-lived retry cookie stops a second stateless callback from looping.
      if (readCookie(c.req.raw, DISCORD_OAUTH_RETRY_COOKIE)) {
        return fail(
          'no state again after redirecting to /api/discord/login; stopping',
          'Discord login failed',
          'Discord did not send the sign-in state back to the game. Open the game and start the sign-in again.',
          400,
          [clearStateCookie, clearRetryCookie],
        )
      }
      console.warn('[discord-oauth] callback: no state parameter; redirecting to /api/discord/login')
      c.header('Set-Cookie', clearStateCookie)
      c.header('Set-Cookie', retryCookie, { append: true })
      c.header('Cache-Control', 'no-store')
      return c.redirect(`${origin}/api/discord/login`, 302)
    }
    if (!cookieState) {
      return fail(
        'state present but the sign-in cookie is missing',
        'Discord login could not finish',
        'Your browser did not send the sign-in cookie. Allow cookies for this site, then start the sign-in again. If you opened the callback link in another browser, use the same browser for the whole sign-in.',
        400,
      )
    }
    if (state !== cookieState) {
      return fail(
        'state mismatch (older tab, reused link or over 10 minutes)',
        'Discord login expired',
        'This sign-in link was already used, came from an older tab, or took longer than 10 minutes. Start the sign-in again.',
        400,
      )
    }
    if (!code || code.length > 1024) {
      return fail(
        'no usable code',
        'Discord login failed',
        'Discord did not send an approval code. Start the sign-in again.',
        400,
      )
    }
    const fetchImpl = options?.fetchImpl ?? fetch
    let failure = 'token exchange or /users/@me failed'
    const exchanged = await exchangeDiscordCode({
      clientId,
      clientSecret,
      code,
      redirectUri: `${origin}/api/discord/callback`,
      fetchImpl,
      onFailure: (reason) => {
        failure = `token exchange failed: ${reason}`
      },
    })
    const accessToken = exchanged?.accessToken ?? null
    let profile = accessToken
      ? await fetchDiscordProfile(accessToken, fetchImpl, (reason) => {
          failure = `/users/@me failed: ${reason}`
        })
      : null
    if (profile && accessToken) {
      profile = await withGuildProfile(profile, {
        guildId: exchanged?.guildId,
        accessToken,
        botToken: env.DISCORD_BOT_TOKEN,
        fetchImpl,
      })
    }
    if (!profile) {
      return fail(
        failure,
        'Discord login failed',
        'Discord did not confirm the sign-in. Start the sign-in again.',
        502,
      )
    }
    const issued = await sessionStore.issueSession({ discord: profile }, origin, db)
    if (!issued.ok) {
      return fail(
        'could not create a game session',
        'Discord login failed',
        'The game could not create a session. Start the sign-in again.',
        502,
      )
    }
    await db
      .prepare('UPDATE scores SET handle = ?, display_name = ? WHERE player_id = ?')
      .bind(issued.user.handle, issued.user.displayName, issued.user.playerId)
      .run()
    await db
      .prepare('UPDATE player_profiles SET handle = ?, display_name = ? WHERE player_id = ?')
      .bind(issued.user.handle, issued.user.displayName, issued.user.playerId)
      .run()
    // The token travels in the URL fragment (not sent to servers or logs); the page
    // adopts it into the game session and removes it from the address bar.
    c.header('Set-Cookie', clearStateCookie)
    c.header('Set-Cookie', clearRetryCookie, { append: true })
    c.header('Cache-Control', 'no-store')
    return c.redirect(`${origin}/#discord_session=${encodeURIComponent(issued.token)}`, 302)
  })

  // Discord Activity login: swap the OAuth code for an access token (the client secret stays here).
  app.post('/api/discord/token', async (c) => {
    const clientId = env.DISCORD_CLIENT_ID?.trim()
    const clientSecret = env.DISCORD_CLIENT_SECRET?.trim()
    if (!clientId || !clientSecret) {
      return c.json({ error: 'Discord login is not configured.' }, 503)
    }
    const body = (await c.req.json().catch(() => ({}))) as { code?: unknown }
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    if (!code || code.length > 1024) return c.json({ error: 'Missing code.' }, 400)
    const fetchImpl = options?.fetchImpl ?? fetch
    const exchanged = await exchangeDiscordCode({
      clientId,
      clientSecret,
      code,
      fetchImpl,
      onFailure: (reason) => console.warn(`[discord-oauth] token: token exchange failed: ${reason}`),
    })
    if (!exchanged) return c.json({ error: 'Discord login failed.' }, 502)
    return c.json({ access_token: exchanged.accessToken })
  })

  app.get('/api/realms', (c) => {
    const modeParam = c.req.query('mode') ?? 'survival'
    if (modeParam !== 'survival') {
      return c.json({ error: 'Unknown mode.' }, 400)
    }
    const mode = modeParam as SharedMode
    return c.json({
      mode,
      realms: PUBLIC_REALMS.map((realm) => ({
        id: realm.id,
        name: realm.name,
        players: env.realms?.count(mode, realm.id) ?? 0,
      })),
    })
  })

  app.get('/api/leaderboard', async (c) => {
    const boardParam = c.req.query('board') ?? 'global'
    if (!isBoardId(boardParam)) return c.json({ error: 'Unknown board.' }, 400)
    const board: BoardId = boardParam
    const requested = Number(c.req.query('limit'))
    const limit = Math.max(1, Math.min(LEADERBOARD_LIMIT, requested || LEADERBOARD_LIMIT))
    const session = c.get('player')
    const player = session ? await scoreOwner(db, session) : null

    // Real players only: one row per player (their best), earliest to reach it first on ties.
    const rows = await db.prepare(
      'SELECT player_id, handle, display_name, MAX(score) AS score, created_at FROM scores WHERE board = ? GROUP BY player_id ORDER BY score DESC, created_at ASC LIMIT ?',
    )
      .bind(board, limit)
      .all<{ player_id: string; handle: string; display_name: string; score: number; created_at: number }>()
    const entries = rows.map((r, i) => ({
      rank: i + 1,
      handle: r.handle,
      displayName: r.display_name || r.handle,
      score: r.score,
      isYou: player ? r.player_id === player.playerId : false,
    }))

    let self: { rank: number; score: number } | null = null
    if (player) {
      const mine = await db.prepare(
        'SELECT MAX(score) AS score FROM scores WHERE board = ? AND player_id = ?',
      )
        .bind(board, player.playerId)
        .first<{ score: number | null }>()
      if (mine?.score) {
        const ahead = await db.prepare(
          'SELECT COUNT(*) AS n FROM (SELECT player_id FROM scores WHERE board = ? GROUP BY player_id HAVING MAX(score) > ?)',
        )
          .bind(board, mine.score)
          .first<{ n: number }>()
        self = { rank: (ahead?.n ?? 0) + 1, score: mine.score }
      }
    }
    return c.json({ board, entries, self })
  })

  app.post('/api/leaderboard', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      board?: unknown
      score?: unknown
    } | null
    if (!body || !isBoardId(body.board)) return c.json({ error: 'Unknown board.' }, 400)
    const board = body.board
    const score = checkBoardValue(board, body.score)
    if (score === null) return c.json({ error: 'Score out of range for this board.' }, 400)
    if (!allowScoreSubmit(player.playerId)) {
      return c.json({ error: 'Too many score submissions. Try again in a minute.' }, 429)
    }
    // A guest merged into an account posts for that account.
    const owner = await scoreOwner(db, player)
    const bestScore = await recordBest(db, owner, board, score, now())
    return c.json({ ok: true, board, best: bestScore, improved: bestScore === score })
  })

  app.get('/api/profile', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const row = await db.prepare(
      'SELECT data FROM player_profiles WHERE player_id = ?',
    )
      .bind(player.playerId)
      .first<{ data: string }>()
    let profile: unknown = null
    try {
      profile = row ? normalizeProfile(JSON.parse(row.data)) : null
    } catch {
      profile = null
    }
    return c.json({ profile })
  })

  app.post('/api/profile', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const text = await c.req.text()
    if (text.length > MAX_PROFILE_BYTES) return c.json({ error: 'Profile too large.' }, 413)
    let incoming: unknown
    try {
      incoming = JSON.parse(text)
    } catch {
      return c.json({ error: 'JSON body required.' }, 400)
    }
    if (!incoming || typeof incoming !== 'object') return c.json({ error: 'JSON body required.' }, 400)

    const merged = await mergeStoredProfile(db, player, incoming, now())
    return c.json({ ok: true, profile: merged })
  })

  app.get('/api/save/:slot', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const slot = c.req.param('slot')
    if (!SLOT_RE.test(slot)) return c.json({ error: 'Invalid save slot.' }, 400)
    const save = await readWorldSave(db, player.playerId, slot)
    return c.json({ save })
  })

  app.put('/api/save/:slot', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const slot = c.req.param('slot')
    if (!SLOT_RE.test(slot)) return c.json({ error: 'Invalid save slot.' }, 400)
    // Shared worlds are run and saved by the server; a browser only saves its private ones.
    if (!isPrivateSlot(slot)) return c.json({ error: 'This world is saved by the server.' }, 403)
    const text = await c.req.text()
    if (text.length > MAX_SAVE_BYTES) return c.json({ error: 'World save too large.' }, 413)
    let save: Record<string, unknown>
    try {
      save = JSON.parse(text) as Record<string, unknown>
    } catch {
      return c.json({ error: 'JSON body required.' }, 400)
    }
    const playSec = save?.playSec
    if (
      !save ||
      typeof save !== 'object' ||
      save.slot !== slot ||
      typeof playSec !== 'number' ||
      !Number.isFinite(playSec) ||
      playSec < 0
    ) {
      return c.json({ error: 'Not a world save for this slot.' }, 400)
    }

    const stored = await writeWorldSave(db, player.playerId, slot, text, playSec, now())
    return c.json({ ok: true, stored })
  })

  app.delete('/api/save/:slot', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const slot = c.req.param('slot')
    if (!SLOT_RE.test(slot)) return c.json({ error: 'Invalid save slot.' }, 400)
    await db.prepare('DELETE FROM world_saves WHERE player_id = ? AND slot = ?')
      .bind(player.playerId, slot)
      .run()
    // Drop the world's summary too, so the profile merge does not bring it back.
    const row = await db.prepare('SELECT data FROM player_profiles WHERE player_id = ?')
      .bind(player.playerId)
      .first<{ data: string }>()
    if (row) {
      let profile
      try {
        profile = normalizeProfile(JSON.parse(row.data))
      } catch {
        profile = null
      }
      if (profile && profile.worlds[slot]) {
        delete profile.worlds[slot]
        await db.prepare('UPDATE player_profiles SET data = ?, updated_at = ? WHERE player_id = ?')
          .bind(JSON.stringify(profile), now(), player.playerId)
          .run()
      }
    }
    return c.json({ ok: true })
  })

  app.post('/api/feedback', async (c) => {
    const player = c.get('player')
    if (!player) return c.json({ error: 'Bearer token required.' }, 401)
    const body = (await c.req.json().catch(() => null)) as {
      context?: string
      vote?: string
      tags?: string[]
      note?: string
    } | null
    if (!body || (body.vote !== 'up' && body.vote !== 'down')) {
      return c.json({ error: 'Valid vote required.' }, 400)
    }
    await db.prepare(
      'INSERT INTO feedback (id, player_id, context, vote, tags, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(
        crypto.randomUUID(),
        player.playerId,
        String(body.context ?? 'general').slice(0, 64),
        body.vote,
        JSON.stringify(Array.isArray(body.tags) ? body.tags.slice(0, 6) : []),
        String(body.note ?? '').slice(0, 240),
        Date.now(),
      )
      .run()
    return c.json({ ok: true })
  })

  app.post('/api/telemetry', async (c) => {
    const player = c.get('player')
    const body = (await c.req.json().catch(() => null)) as {
      sessionId?: string
      events?: Array<{ name: string; at?: number; data?: Record<string, unknown> }>
      botStats?: Array<{ handle: string; role: string; [k: string]: unknown }>
    } | null
    if (!body) return c.json({ error: 'Invalid telemetry payload.' }, 400)

    const stmts: SqlStatement[] = []
    const now = Date.now()
    const sid = String(body.sessionId ?? 'anon').slice(0, 48)
    const pid = player?.playerId ?? 'anon'
    for (const ev of (body.events ?? []).slice(0, 40)) {
      stmts.push(
        db.prepare(
          'INSERT INTO telemetry_events (id, session_id, player_id, name, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(
          crypto.randomUUID(),
          sid,
          pid,
          String(ev.name ?? 'event').slice(0, 32),
          JSON.stringify(ev.data ?? {}).slice(0, 1024),
          ev.at ?? now,
        ),
      )
    }
    for (const bs of (body.botStats ?? []).slice(0, 12)) {
      stmts.push(
        db.prepare(
          'INSERT INTO bot_stats (id, world_id, handle, role, metrics, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(
          crypto.randomUUID(),
          'world-main',
          String(bs.handle ?? 'bot').slice(0, 24),
          String(bs.role ?? 'bot').slice(0, 24),
          JSON.stringify(bs).slice(0, 1024),
          now,
        ),
      )
    }
    if (stmts.length > 0) await db.transaction(stmts)
    return c.json({ ok: true })
  })

  app.get('/api/admin/metrics', async (c) => {
    if (!(await metricsSecretMatches(c.req.header('x-admin-secret'), env.ADMIN_METRICS_SECRET))) {
      return c.json({ error: 'Unauthorized.' }, 401)
    }
    const since = Date.now() - 86_400_000
    const [plays, fb, worlds] = await Promise.all([
      db.prepare(
        'SELECT COUNT(*) as events, COUNT(DISTINCT player_id) as uniquePlayers FROM telemetry_events WHERE created_at >= ?',
      )
        .bind(since)
        .first<{ events: number; uniquePlayers: number }>(),
      db.prepare(
        "SELECT SUM(CASE WHEN vote = 'up' THEN 1 ELSE 0 END) as upVotes, SUM(CASE WHEN vote = 'down' THEN 1 ELSE 0 END) as downVotes FROM feedback WHERE created_at >= ?",
      )
        .bind(since)
        .first<{ upVotes: number | null; downVotes: number | null }>(),
      db.prepare('SELECT COUNT(*) as total FROM worlds').first<{ total: number }>(),
    ])
    return c.json({
      plays24h: plays?.events ?? 0,
      uniquePlayers24h: plays?.uniquePlayers ?? 0,
      feedbackUp: fb?.upVotes ?? 0,
      feedbackDown: fb?.downVotes ?? 0,
      worlds: worlds?.total ?? 0,
    })
  })

  app.notFound(async (c) => {
    if (c.req.path.startsWith('/api/')) {
      return withFramingHeaders(c.json({ error: 'Not found.' }, 404))
    }
    return withFramingHeaders(await env.serveSite(c.req.raw))
  })

  return app
}
