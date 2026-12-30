// The browser's side of the player account: a Discord account or a guest, its session token,
// invite links, and the scores, feedback and telemetry sent to the game server.

import { SITE_URL } from '../config'
import { isInDiscordActivity } from './discord'

export interface PlayerIdentity {
  authenticated: boolean
  userId: string
  handle: string
  displayName: string
  token: string | null
}

export interface GameSyncParams {
  room?: string
  mode?: string
  world?: string
  seed?: string
}

export interface FeedbackReport {
  context: string
  vote: 'up' | 'down'
  tags?: string[]
  note?: string
}

interface TelemetryEvent {
  name: 'session_start' | 'invite_copied' | 'invite_joined' | 'human_style'
  at: number
  data: Record<string, string | number | boolean>
}

export interface AccountState {
  ready: boolean
  params: GameSyncParams
  player: PlayerIdentity
}

interface SessionResponse {
  playerId?: string
  handle?: string
  displayName?: string
  token?: string
  authenticated?: boolean
  mergedGuest?: boolean
}

const PARAM_KEYS: ReadonlyArray<keyof GameSyncParams> = ['room', 'mode', 'world', 'seed']
const SAFE_PARAM_RE = /^[a-zA-Z0-9_-]{1,32}$/
const GUEST_KEY = 'minicraft_skyward_guest_v1'
const DISCORD_SESSION_KEY = 'minicraft_skyward_discord_v1'
const SESSION_TOKEN_RE = /^fbs_[A-Za-z0-9_-]{20,128}$/
const TELEMETRY_FLUSH_MS = 30_000
const TELEMETRY_BATCH = 20

function sanitizeParams(raw: Record<string, unknown>): GameSyncParams {
  const out: GameSyncParams = {}
  for (const key of PARAM_KEYS) {
    const value = raw[key]
    if (typeof value === 'string' && SAFE_PARAM_RE.test(value)) out[key] = value
  }
  return out
}

function readStored(key: string): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Iframes may block storage; the session carries on in memory.
  }
}

function storedString(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key]
  return typeof value === 'string' && value ? value : undefined
}

/** The guest this browser plays as when signed out. */
function readStoredGuest(): { userId: string; token: string } | null {
  const stored = readStored(GUEST_KEY)
  const userId = storedString(stored, 'userId')
  const token = storedString(stored, 'token')
  return userId?.startsWith('guest:') && token ? { userId, token } : null
}

function writeStoredGuest({ userId, handle, displayName, token }: PlayerIdentity): void {
  writeStored(GUEST_KEY, { userId, handle, displayName, token })
}

/** The Discord website sign-in saved on this device, renewed on the next visit. */
function readStoredDiscordSession(): string | null {
  const token = storedString(readStored(DISCORD_SESSION_KEY), 'token')
  return token && SESSION_TOKEN_RE.test(token) ? token : null
}

function initialGuest(): PlayerIdentity {
  const suffix = Math.floor(1000 + Math.random() * 9000)
  const guest: PlayerIdentity = {
    authenticated: false,
    userId: `guest_${crypto.randomUUID().slice(0, 12)}`,
    handle: `crafter_${suffix}`,
    displayName: `Crafter_${suffix}`,
    token: null,
  }
  if (typeof window === 'undefined') return guest
  const stored = readStored(GUEST_KEY)
  const userId = storedString(stored, 'userId')
  // Only a guest is kept here; anything else starts over.
  if (!userId?.startsWith('guest')) return guest
  return {
    ...guest,
    userId,
    handle: storedString(stored, 'handle') ?? guest.handle,
    displayName: storedString(stored, 'displayName') ?? guest.displayName,
    token: storedString(stored, 'token') ?? null,
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

class PlayerAccount {
  private readonly sessionId = crypto.randomUUID()
  private state: AccountState
  private readonly listeners = new Set<(state: AccountState) => void>()
  private readonly telemetryQueue: TelemetryEvent[] = []
  private initPromise: Promise<AccountState> | null = null
  /** The guest whose progress the server merged into the signed-in account this visit. */
  mergedGuestId: string | null = null

  constructor() {
    const params =
      typeof window === 'undefined'
        ? {}
        : sanitizeParams(Object.fromEntries(new URLSearchParams(window.location.search)))
    this.state = { ready: false, params, player: initialGuest() }
  }

  getState(): AccountState {
    return this.state
  }

  getAuthHeaders(): Record<string, string> {
    const token = this.state.player.token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  subscribe(listener: (state: AccountState) => void): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private update(changes: Partial<AccountState>): void {
    this.state = { ...this.state, ...changes }
    for (const listener of this.listeners) listener(this.state)
  }

  init(): Promise<AccountState> {
    this.initPromise ??= this.start()
    return this.initPromise
  }

  private async start(): Promise<AccountState> {
    if (typeof window === 'undefined') {
      this.state = { ...this.state, ready: true }
      return this.state
    }
    // A saved Discord website session is renewed; otherwise this browser plays as its guest.
    const discordToken = isInDiscordActivity() ? null : readStoredDiscordSession()
    const restored =
      discordToken !== null && (await this.mintSession({ sessionToken: discordToken, mergeGuest: false }))
    if (!restored) {
      if (discordToken) writeStored(DISCORD_SESSION_KEY, null)
      await this.mintSession()
    }
    this.update({ ready: true })
    setInterval(() => void this.flushTelemetry(), TELEMETRY_FLUSH_MS)
    return this.state
  }

  private async mintSession(
    opts: {
      discordAccessToken?: string
      /** Guild the Activity was opened in, so the server can read the server profile name. */
      discordGuildId?: string | null
      /** Existing session token to renew (Discord website sign-in). */
      sessionToken?: string
      /** Carry the stored guest's progress into the account (default true). */
      mergeGuest?: boolean
    } = {},
  ): Promise<boolean> {
    const storedGuest = readStoredGuest()
    const signingIn = Boolean(opts.discordAccessToken || opts.sessionToken)
    const { handle, displayName } = this.state.player
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(opts.sessionToken ? { Authorization: `Bearer ${opts.sessionToken}` } : this.getAuthHeaders()),
        },
        body: JSON.stringify({
          discordAccessToken: opts.discordAccessToken,
          discordGuildId: opts.discordGuildId ?? undefined,
          handle,
          displayName,
          // First signed-in play on a browser that played as a guest: carry that progress over.
          mergeGuestToken: signingIn && (opts.mergeGuest ?? true) ? storedGuest?.token : undefined,
        }),
      })
      if (!res.ok) return false
      const data = (await res.json()) as SessionResponse
      if (!data.token || !data.playerId) return false

      const player: PlayerIdentity = {
        userId: data.playerId,
        handle: data.handle ?? handle,
        displayName: data.displayName ?? displayName,
        token: data.token,
        authenticated: Boolean(data.authenticated),
      }
      if (data.mergedGuest && storedGuest) this.mergedGuestId = storedGuest.userId
      if (player.userId.startsWith('guest:')) writeStoredGuest(player)
      else if (!isInDiscordActivity()) writeStored(DISCORD_SESSION_KEY, { token: player.token })
      this.update({ player })
      return true
    } catch {
      // Offline: solo play carries on without a session.
      return false
    }
  }

  private isDiscordAccount(): boolean {
    const { authenticated, userId } = this.state.player
    return authenticated && userId.startsWith('discord:')
  }

  /**
   * Signs in with a Discord Activity access token. The server checks the token with
   * Discord and takes the player id, handle and game name from the Discord account.
   */
  async signInWithDiscord(accessToken: string, guildId?: string | null): Promise<boolean> {
    await this.init()
    if (this.state.player.authenticated) return false
    return (
      (await this.mintSession({ discordAccessToken: accessToken, discordGuildId: guildId })) &&
      this.isDiscordAccount()
    )
  }

  /**
   * Adopts the session that /api/discord/callback created for a Discord website sign-in.
   * It renews the session so the browser gets a fresh token, and keeps the Discord name.
   */
  async adoptSessionToken(sessionToken: string): Promise<boolean> {
    if (this.state.player.authenticated) return false
    return (await this.mintSession({ sessionToken })) && this.isDiscordAccount()
  }

  async setDisplayName(name: string): Promise<void> {
    const { player } = this.state
    if (player.authenticated) return
    const clean = name.trim().slice(0, 20)
    if (!clean) return
    // Keep the case the player typed: "HostA" stays "HostA", not "hosta".
    const handle =
      clean
        .replace(/[^A-Za-z0-9_]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18) || player.handle
    const renamed = { ...player, displayName: clean, handle }
    writeStoredGuest(renamed)
    this.update({ player: renamed })
    await this.mintSession()
  }

  syncParams(params: GameSyncParams): void {
    const clean = sanitizeParams({ ...params })
    this.update({ params: clean })
    // Discord keeps its own parameters in the address, so leave that one alone.
    if (typeof window === 'undefined' || isInDiscordActivity()) return
    try {
      const url = new URL(window.location.href)
      for (const key of PARAM_KEYS) {
        const value = clean[key]
        if (value) url.searchParams.set(key, value)
        else url.searchParams.delete(key)
      }
      window.history.replaceState(null, '', url.pathname + url.search)
    } catch {
      // Ignore history restrictions
    }
  }

  async copyInviteLink(params: GameSyncParams): Promise<{ ok: boolean; url: string }> {
    const clean = sanitizeParams({ ...params })
    // Inside Discord the page address is Discord's proxy, so share the public site.
    const base = isInDiscordActivity() ? SITE_URL : `${window.location.origin}${window.location.pathname}`
    const link = new URL(base)
    for (const key of PARAM_KEYS) {
      const value = clean[key]
      if (value) link.searchParams.set(key, value)
    }
    this.track('invite_copied', {
      room: clean.room ?? '',
      world: clean.world ?? '',
      mode: clean.mode ?? '',
    })
    const url = link.toString()
    return { ok: await copyText(url), url }
  }

  toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  private async post(path: string, body: unknown): Promise<Response | null> {
    if (typeof fetch === 'undefined') return null
    try {
      return await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() },
        body: JSON.stringify(body),
      })
    } catch {
      // Ignore transient offline failures
      return null
    }
  }

  /** Posts a score to the game's board; resolves to the player's best, or null. */
  async reportScore(report: { board: string; score: number }): Promise<{ best: number } | null> {
    const res = await this.post('/api/leaderboard', report)
    if (!res?.ok) return null
    const data = (await res.json().catch(() => null)) as { best?: number } | null
    return typeof data?.best === 'number' ? { best: data.best } : null
  }

  async submitFeedback(report: FeedbackReport): Promise<void> {
    await this.post('/api/feedback', {
      context: report.context.slice(0, 64),
      vote: report.vote,
      tags: report.tags?.slice(0, 6),
      note: report.note?.trim().slice(0, 240),
    })
  }

  track(name: TelemetryEvent['name'], data: TelemetryEvent['data'] = {}): void {
    this.telemetryQueue.push({ name, at: Date.now(), data })
    if (this.telemetryQueue.length >= TELEMETRY_BATCH) void this.flushTelemetry()
  }

  async flushTelemetry(botStats?: Record<string, unknown>[]): Promise<void> {
    if (this.telemetryQueue.length === 0 && !botStats?.length) return
    const events = this.telemetryQueue.splice(0, 40)
    await this.post('/api/telemetry', { sessionId: this.sessionId, events, botStats })
  }
}

export const playerAccount = new PlayerAccount()
