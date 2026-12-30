// Self-contained Freebuff Game Bridge SDK (fb-game-v1)
// Handles Community iframe handshake, #fb_auth hash extraction & stripping,
// Bearer token lifecycle, URL param sync, one-click invite links, fullscreen,
// score/progress/feedback/subscription/telemetry reporting, and zero-block guest fallback.

import { GAME_ID, GAME_VERSION, SITE_URL } from '../config'

export type GameLeague = 'bronze' | 'silver' | 'gold' | null

export interface GamePlayerIdentity {
  authenticated: boolean
  userId: string
  handle: string
  displayName: string
  avatarUrl: string | null
  league: GameLeague
  token: string | null
  tokenExpiresAt: number | null
}

export interface GameSyncParams {
  room?: string
  code?: string
  mode?: string
  level?: string
  world?: string
  team?: string
  seed?: string
}

export interface ScoreReport {
  board: string
  score: number
  sortOrder?: 'desc' | 'asc'
  metricLabel?: string
  meta?: Record<string, string | number | boolean>
}

export interface ProgressReport {
  chapter?: string
  level?: string
  completed?: boolean
  xpDelta?: number
  prizeId?: string
  prizeLabel?: string
}

export interface FeedbackReport {
  context: string
  vote: 'up' | 'down'
  tags?: string[]
  note?: string
}

export interface TelemetryEvent {
  name:
    | 'session_start'
    | 'level_start'
    | 'level_complete'
    | 'level_fail'
    | 'match_end'
    | 'invite_copied'
    | 'invite_joined'
    | 'perf_sample'
    | 'human_style'
  at: number
  data: Record<string, string | number | boolean>
}

export interface BridgeInitState {
  ready: boolean
  inIframe: boolean
  postId: string | null
  communityUrl: string | null
  subscribed: boolean
  fullscreen: boolean
  autoFullscreenRequested: boolean
  params: GameSyncParams
  player: GamePlayerIdentity
}

const PROTOCOL = 'fb-game-v1'
const PARAM_KEYS: ReadonlyArray<keyof GameSyncParams> = [
  'room',
  'code',
  'mode',
  'level',
  'world',
  'team',
  'seed',
]
const SAFE_PARAM_RE = /^[a-zA-Z0-9_-]{1,32}$/
const STORAGE_KEY = 'minicraft_skyward_guest_v1'
const DISCORD_SESSION_KEY = 'minicraft_skyward_discord_v1'
const SESSION_TOKEN_RE = /^fbs_[A-Za-z0-9_-]{20,128}$/

function isTrustedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin)
    if (url.hostname === 'freebuff.com' || url.hostname.endsWith('.freebuff.com')) {
      return url.protocol === 'https:'
    }
    if (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '[::1]'
    ) {
      return url.protocol === 'http:' || url.protocol === 'https:'
    }
    return false
  } catch {
    return false
  }
}

function sanitizeParams(raw: Record<string, unknown> | undefined): GameSyncParams {
  const out: GameSyncParams = {}
  if (!raw) return out
  for (const key of PARAM_KEYS) {
    const value = raw[key]
    if (typeof value === 'string' && SAFE_PARAM_RE.test(value)) {
      out[key] = value
    }
  }
  return out
}

function readLocalGuest(): {
  userId?: string
  handle?: string
  displayName?: string
  token?: string
} | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
      handle: typeof parsed.handle === 'string' ? parsed.handle : undefined,
      displayName:
        typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
      token: typeof parsed.token === 'string' ? parsed.token : undefined,
    }
  } catch {
    return null
  }
}

/** The guest this browser plays as when signed out (never a Freebuff account session). */
function readStoredGuest(): { userId: string; token: string } | null {
  const stored = readLocalGuest()
  return stored?.userId?.startsWith('guest:') && stored.token
    ? { userId: stored.userId, token: stored.token }
    : null
}

function writeLocalGuest(player: GamePlayerIdentity): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        userId: player.userId,
        handle: player.handle,
        displayName: player.displayName,
        token: player.token,
      }),
    )
  } catch {
    // Cross-origin iframes may block storage; in-memory token continues cleanly.
  }
}

/** True inside the Discord Activity iframe (the SDK adds `frame_id` to the URL). */
function inDiscordActivityFrame(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('frame_id')
}

/** The Discord website sign-in saved on this device, renewed on the next visit. */
function readStoredDiscordSession(): string | null {
  try {
    const raw = window.localStorage.getItem(DISCORD_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown }
    return typeof parsed.token === 'string' && SESSION_TOKEN_RE.test(parsed.token)
      ? parsed.token
      : null
  } catch {
    return null
  }
}

function writeStoredDiscordSession(token: string): void {
  try {
    window.localStorage.setItem(DISCORD_SESSION_KEY, JSON.stringify({ token }))
  } catch {
    // Cross-origin iframes may block storage; the in-memory session continues cleanly.
  }
}

function clearStoredDiscordSession(): void {
  try {
    window.localStorage.removeItem(DISCORD_SESSION_KEY)
  } catch {
    // Ignore storage errors.
  }
}

function randomGuestIdentity(): GamePlayerIdentity {
  const suffix = Math.floor(1000 + Math.random() * 9000)
  return {
    authenticated: false,
    userId: `guest_${crypto.randomUUID().slice(0, 12)}`,
    handle: `crafter_${suffix}`,
    displayName: `Crafter_${suffix}`,
    avatarUrl: null,
    league: null,
    token: null,
    tokenExpiresAt: null,
  }
}

async function copyTextFallback(text: string): Promise<boolean> {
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

export class FreebuffGameSDK {
  readonly gameId: string
  readonly version: string
  readonly sessionId: string = crypto.randomUUID()

  private state: BridgeInitState
  private hostOrigin: string | null = null
  private listeners = new Set<(state: BridgeInitState) => void>()
  private copyResolvers: Array<(res: { ok: boolean; url: string }) => void> = []
  private telemetryQueue: TelemetryEvent[] = []
  private refreshTimer: ReturnType<typeof setTimeout> | null = null
  private telemetryTimer: ReturnType<typeof setInterval> | null = null
  private initPromise: Promise<BridgeInitState> | null = null
  private hashToken: string | null = null
  /** The signed Freebuff identity Community handed over (fb:init / fb:token), if signed in. */
  private bridgeJwt: string | null = null
  /** The guest whose progress the server merged into the signed-in account this visit. */
  mergedGuestId: string | null = null

  constructor(gameId = GAME_ID, version = GAME_VERSION) {
    this.gameId = gameId
    this.version = version

    const isBrowser = typeof window !== 'undefined'
    const inIframe = isBrowser && window.parent !== window
    const initialParams: GameSyncParams = {}
    let postId: string | null = null
    let autoFs = false

    if (isBrowser) {
      // 1. Parse search query params
      const search = new URLSearchParams(window.location.search)
      for (const key of PARAM_KEYS) {
        const val = search.get(key)
        if (val && SAFE_PARAM_RE.test(val)) initialParams[key] = val
      }
      if (search.get('autofs') === '1') autoFs = true

      // 2. Parse & immediately strip #fb_auth=...&fs=1&post=...&room=...
      if (window.location.hash && window.location.hash.length > 1) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1))
        const authToken = hashParams.get('fb_auth')
        const fsFlag = hashParams.get('fs')
        const postParam = hashParams.get('post')
        if (authToken) this.hashToken = authToken
        if (fsFlag === '1') autoFs = true
        if (postParam && SAFE_PARAM_RE.test(postParam)) postId = postParam
        for (const key of PARAM_KEYS) {
          const val = hashParams.get(key)
          if (val && SAFE_PARAM_RE.test(val)) initialParams[key] = val
        }
        if (authToken || fsFlag || postParam) {
          try {
            const cleanUrl = window.location.pathname + window.location.search
            window.history.replaceState(null, '', cleanUrl)
          } catch {
            // Ignore history restrictions
          }
        }
      }
    }

    const raw = isBrowser ? readLocalGuest() : null
    // Older builds kept the signed-in account in this key; a signed-out visit starts as a guest.
    const stored = raw?.userId?.startsWith('fb:') ? null : raw
    const basePlayer = randomGuestIdentity()
    if (stored?.userId) basePlayer.userId = stored.userId
    if (stored?.handle) basePlayer.handle = stored.handle
    if (stored?.displayName) basePlayer.displayName = stored.displayName
    if (stored?.token) basePlayer.token = stored.token

    this.state = {
      ready: false,
      inIframe,
      postId,
      communityUrl: postId
        ? `https://freebuff.com/community/p/${postId}`
        : null,
      subscribed: false,
      fullscreen: false,
      autoFullscreenRequested: autoFs,
      params: initialParams,
      player: basePlayer,
    }
  }

  getState(): BridgeInitState {
    return this.state
  }

  getAuthHeaders(): Record<string, string> {
    const token = this.state.player.token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  subscribe(listener: (state: BridgeInitState) => void): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state)
    }
  }

  private postToHost(payload: Record<string, unknown>): void {
    if (typeof window === 'undefined' || !this.state.inIframe) return
    try {
      window.parent.postMessage(
        { protocol: PROTOCOL, ...payload },
        this.hostOrigin ?? '*',
      )
    } catch {
      // Ignore cross-origin postMessage errors
    }
  }

  init(): Promise<BridgeInitState> {
    if (this.initPromise) return this.initPromise
    if (typeof window === 'undefined') {
      this.state = { ...this.state, ready: true }
      return Promise.resolve(this.state)
    }

    this.initPromise = new Promise<BridgeInitState>((resolve) => {
      let settled = false
      const finish = async () => {
        if (settled) return
        settled = true
        // Signed in (Community bridge or a #fb_auth pop-out): the account. Outside the Discord
        // Activity, a saved Discord website session comes next: renew it. Otherwise this
        // browser's guest.
        const bridged = this.bridgeJwt ?? this.hashToken ?? undefined
        const discordToken = bridged || inDiscordActivityFrame() ? null : readStoredDiscordSession()
        if (bridged) {
          await this.mintServerSession({ bridgeToken: bridged })
        } else if (discordToken) {
          const restored = await this.mintServerSession({
            sessionToken: discordToken,
            mergeGuest: false,
          })
          if (!restored) {
            clearStoredDiscordSession()
            await this.mintServerSession()
          }
        } else {
          await this.mintServerSession()
        }
        this.state = { ...this.state, ready: true }
        this.emit()
        this.startTelemetryFlusher()
        resolve(this.state)
      }

      window.addEventListener('message', (event: MessageEvent) => {
        if (!isTrustedOrigin(event.origin)) return
        const data = event.data as Record<string, unknown> | null
        if (!data || data.protocol !== PROTOCOL || typeof data.type !== 'string') {
          return
        }
        this.hostOrigin = event.origin

        if (data.type === 'fb:init') {
          const p = (data.player ?? {}) as Record<string, unknown>
          const forwardedParams = sanitizeParams(
            data.params as Record<string, unknown> | undefined,
          )
          const mergedParams = { ...this.state.params, ...forwardedParams }
          const signedIn = p.authenticated === true && typeof p.token === 'string' && p.token.length > 0
          // Signed out, Community sends a placeholder 'Guest'; keep this browser's own guest instead.
          const player: GamePlayerIdentity = signedIn
            ? {
                authenticated: true,
                userId: typeof p.userId === 'string' && p.userId ? p.userId : this.state.player.userId,
                handle: typeof p.handle === 'string' && p.handle ? p.handle : this.state.player.handle,
                displayName:
                  typeof p.displayName === 'string' && p.displayName
                    ? p.displayName
                    : this.state.player.displayName,
                avatarUrl: typeof p.avatarUrl === 'string' ? p.avatarUrl : null,
                league:
                  p.league === 'bronze' || p.league === 'silver' || p.league === 'gold'
                    ? p.league
                    : null,
                token: p.token as string,
                tokenExpiresAt:
                  typeof p.tokenExpiresAt === 'number' ? p.tokenExpiresAt : null,
              }
            : this.state.player
          if (signedIn) this.bridgeJwt = p.token as string
          this.state = {
            ...this.state,
            postId:
              typeof data.postId === 'string' ? data.postId : this.state.postId,
            communityUrl:
              typeof data.communityUrl === 'string'
                ? data.communityUrl
                : this.state.communityUrl,
            subscribed: Boolean(data.subscribed),
            fullscreen: Boolean(data.fullscreen),
            params: mergedParams,
            player,
          }
          this.scheduleTokenRefresh()
          this.emit()
          if (settled) {
            // Community answered after the 600 ms fallback started a guest session: switch to the account.
            if (signedIn) void this.mintServerSession({ bridgeToken: this.bridgeJwt ?? undefined })
          } else {
            void finish()
          }
        } else if (data.type === 'fb:token') {
          if (typeof data.token === 'string' && data.token) {
            const wasSignedIn = this.bridgeJwt !== null
            this.bridgeJwt = data.token
            if (!wasSignedIn && settled) {
              void this.mintServerSession({ bridgeToken: data.token })
              return
            }
            this.state = {
              ...this.state,
              player: {
                ...this.state.player,
                token: data.token,
                tokenExpiresAt:
                  typeof data.tokenExpiresAt === 'number'
                    ? data.tokenExpiresAt
                    : Date.now() + 14 * 60_000,
              },
            }
            this.scheduleTokenRefresh()
            this.emit()
          }
        } else if (data.type === 'fb:copy-result') {
          const res = {
            ok: Boolean(data.ok),
            url: typeof data.url === 'string' ? data.url : '',
          }
          const resolver = this.copyResolvers.shift()
          resolver?.(res)
        } else if (data.type === 'fb:subscribed') {
          this.state = { ...this.state, subscribed: Boolean(data.subscribed) }
          this.emit()
        }
      })

      if (this.state.inIframe) {
        this.postToHost({
          type: 'fb:ready',
          gameId: this.gameId,
          version: this.version,
          capabilities: [
            'multiplayer',
            'fullscreen',
            'scores',
            'feedback',
            'notifications',
          ],
        })
        // Zero-block fallback if standalone or host does not answer within 600ms
        setTimeout(() => {
          void finish()
        }, 600)
      } else {
        void finish()
      }
    })

    return this.initPromise
  }

  private scheduleTokenRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    if (!this.state.inIframe || !this.state.player.tokenExpiresAt) return
    const ms = Math.max(
      30_000,
      this.state.player.tokenExpiresAt - Date.now() - 3 * 60_000,
    )
    this.refreshTimer = setTimeout(() => {
      this.postToHost({ type: 'fb:refresh-token' })
    }, ms)
  }

  private async mintServerSession(
    opts: {
      bridgeToken?: string
      discordAccessToken?: string
      /** Existing session token to renew (Discord website sign-in). */
      sessionToken?: string
      /** Carry the stored guest's progress into the account (default true). */
      mergeGuest?: boolean
    } = {},
  ): Promise<boolean> {
    if (typeof fetch === 'undefined') return false
    const storedGuest = readStoredGuest()
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // A guest renews its own session; a bridge token or an explicit session speaks for itself.
          ...(opts.sessionToken
            ? { Authorization: `Bearer ${opts.sessionToken}` }
            : opts.bridgeToken
              ? {}
              : this.getAuthHeaders()),
        },
        body: JSON.stringify({
          bridgeToken: opts.bridgeToken,
          discordAccessToken: opts.discordAccessToken,
          handle: this.state.player.handle,
          displayName: this.state.player.displayName,
          // First signed-in play on a browser that played as a guest: carry that progress over.
          mergeGuestToken:
            (opts.mergeGuest ?? true) &&
            (opts.bridgeToken || opts.discordAccessToken || opts.sessionToken)
              ? storedGuest?.token
              : undefined,
        }),
      })
      if (!res.ok) return false
      const data = (await res.json()) as {
        playerId?: string
        handle?: string
        displayName?: string
        token?: string
        authenticated?: boolean
        expiresAt?: number
        mergedGuest?: boolean
      }
      if (data.token && data.playerId) {
        const nextPlayer: GamePlayerIdentity = {
          ...this.state.player,
          userId: data.playerId,
          handle: data.handle ?? this.state.player.handle,
          displayName: data.displayName ?? this.state.player.displayName,
          token: data.token,
          authenticated: Boolean(data.authenticated),
          tokenExpiresAt: data.expiresAt ?? this.state.player.tokenExpiresAt,
        }
        if (data.mergedGuest && storedGuest) this.mergedGuestId = storedGuest.userId
        this.state = { ...this.state, player: nextPlayer }
        // Outside the Discord Activity, remember the Discord website session so a reload keeps
        // the Discord name. Freebuff accounts come from Freebuff on each visit.
        if (!inDiscordActivityFrame()) {
          if (data.playerId.startsWith('discord:')) writeStoredDiscordSession(nextPlayer.token as string)
          else if (!data.playerId.startsWith('guest:')) clearStoredDiscordSession()
        }
        // Only a guest is remembered on this device; an account comes from Freebuff each visit.
        if (data.playerId.startsWith('guest:')) writeLocalGuest(nextPlayer)
        this.emit()
        return true
      }
      return false
    } catch {
      // Offline / dev fallback stays playable seamlessly
      return false
    }
  }

  /**
   * Signs in with a Discord Activity access token. The server checks the token with
   * Discord and takes the player id, handle and game name from the Discord account.
   */
  async signInWithDiscord(accessToken: string): Promise<boolean> {
    if (this.state.player.authenticated) return false
    const ok = await this.mintServerSession({ discordAccessToken: accessToken })
    return ok && this.state.player.authenticated && this.state.player.userId.startsWith('discord:')
  }

  /**
   * Adopts the session that /api/discord/callback created for a Discord website sign-in.
   * It renews the session so the browser gets a fresh token, and keeps the Discord name.
   */
  async adoptSessionToken(sessionToken: string): Promise<boolean> {
    if (this.state.player.authenticated) return false
    const ok = await this.mintServerSession({ sessionToken })
    return ok && this.state.player.authenticated && this.state.player.userId.startsWith('discord:')
  }

  async setDisplayName(name: string): Promise<void> {
    if (this.state.player.authenticated) return
    const clean = name.trim().slice(0, 20)
    if (!clean) return
    // Keep the case the player typed: "HostA" stays "HostA", not "hosta".
    const handle =
      clean
        .replace(/[^A-Za-z0-9_]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18) || this.state.player.handle
    this.state = {
      ...this.state,
      player: {
        ...this.state.player,
        displayName: clean,
        handle,
      },
    }
    writeLocalGuest(this.state.player)
    this.emit()
    await this.mintServerSession()
  }

  syncParams(params: GameSyncParams): void {
    const clean = sanitizeParams(params as Record<string, unknown>)
    this.state = { ...this.state, params: clean }
    this.emit()
    if (this.state.inIframe) {
      this.postToHost({ type: 'fb:sync-params', params: clean })
    } else if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        for (const key of PARAM_KEYS) {
          if (clean[key]) url.searchParams.set(key, clean[key]!)
          else url.searchParams.delete(key)
        }
        window.history.replaceState(null, '', url.pathname + url.search)
      } catch {
        // Ignore history restrictions
      }
    }
  }

  buildShareUrl(params?: GameSyncParams): string {
    const merged = sanitizeParams(
      (params ?? this.state.params) as Record<string, unknown>,
    )
    const base =
      this.state.communityUrl ??
      (typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : SITE_URL)
    const url = new URL(base)
    for (const key of PARAM_KEYS) {
      if (merged[key]) url.searchParams.set(key, merged[key]!)
    }
    return url.toString()
  }

  async copyInviteLink(
    params?: GameSyncParams,
  ): Promise<{ ok: boolean; url: string }> {
    const merged = sanitizeParams(
      (params ?? this.state.params) as Record<string, unknown>,
    )
    const fallbackUrl = this.buildShareUrl(merged)
    this.track('invite_copied', {
      room: merged.room ?? '',
      world: merged.world ?? '',
      mode: merged.mode ?? '',
    })

    if (this.state.inIframe && this.hostOrigin) {
      return new Promise((resolve) => {
        const timer = setTimeout(async () => {
          const ok = await copyTextFallback(fallbackUrl)
          resolve({ ok, url: fallbackUrl })
        }, 700)
        this.copyResolvers.push((res) => {
          clearTimeout(timer)
          resolve(res.url ? res : { ok: res.ok, url: fallbackUrl })
        })
        this.postToHost({ type: 'fb:copy-invite', params: merged })
      })
    }

    const ok = await copyTextFallback(fallbackUrl)
    return { ok, url: fallbackUrl }
  }

  requestFullscreen(mode: 'inline' | 'new-tab' = 'inline'): void {
    if (this.state.inIframe) {
      this.postToHost({ type: 'fb:request-fullscreen', mode })
      if (mode === 'inline') {
        try {
          void document.documentElement.requestFullscreen?.()
        } catch {
          // Host will handle fullscreen
        }
      }
      return
    }
    if (typeof document !== 'undefined') {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.()
      } else {
        void document.documentElement.requestFullscreen?.().catch(() => {})
      }
    }
  }

  /** Posts a score to the host and the game's own board; resolves to the player's best, or null. */
  async reportScore(report: ScoreReport): Promise<{ best: number } | null> {
    this.postToHost({ type: 'fb:report-score', ...report })
    if (typeof fetch === 'undefined') return null
    try {
      const res = await fetch('/api/leaderboard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.getAuthHeaders(),
        },
        body: JSON.stringify(report),
      })
      if (!res.ok) return null
      const data = (await res.json()) as { best?: number }
      return typeof data.best === 'number' ? { best: data.best } : null
    } catch {
      // Ignore transient offline failures
      return null
    }
  }

  reportProgress(report: ProgressReport): void {
    this.postToHost({ type: 'fb:report-progress', ...report })
  }

  async submitFeedback(report: FeedbackReport): Promise<void> {
    const clean: FeedbackReport = {
      context: report.context.slice(0, 64),
      vote: report.vote,
      tags: report.tags?.slice(0, 6),
      note: report.note?.trim().slice(0, 240),
    }
    this.postToHost({ type: 'fb:feedback', ...clean })
    if (typeof fetch === 'undefined') return
    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.getAuthHeaders(),
        },
        body: JSON.stringify(clean),
      })
    } catch {
      // Ignore offline errors
    }
  }

  promptSubscribe(reason: string): void {
    this.postToHost({ type: 'fb:subscribe-prompt', reason })
    this.state = { ...this.state, subscribed: true }
    this.emit()
  }

  track(
    name: TelemetryEvent['name'],
    data: Record<string, string | number | boolean> = {},
  ): void {
    this.telemetryQueue.push({ name, at: Date.now(), data })
    if (this.telemetryQueue.length >= 20) {
      void this.flushTelemetry()
    }
  }

  private startTelemetryFlusher(): void {
    if (this.telemetryTimer) return
    this.telemetryTimer = setInterval(() => {
      void this.flushTelemetry()
    }, 30_000)
  }

  async flushTelemetry(extraBotStats?: Record<string, unknown>[]): Promise<void> {
    if (this.telemetryQueue.length === 0 && !extraBotStats?.length) return
    const events = this.telemetryQueue.splice(0, 40)
    this.postToHost({
      type: 'fb:telemetry',
      sessionId: this.sessionId,
      events,
    })
    if (typeof fetch === 'undefined') return
    try {
      await fetch('/api/telemetry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.getAuthHeaders(),
        },
        body: JSON.stringify({
          sessionId: this.sessionId,
          events,
          botStats: extraBotStats,
        }),
      })
    } catch {
      // Non-fatal
    }
  }

  destroy(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    if (this.telemetryTimer) clearInterval(this.telemetryTimer)
    void this.flushTelemetry()
  }
}

export const gameSdk = new FreebuffGameSDK()
