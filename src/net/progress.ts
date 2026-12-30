// Keeps a player's progress safe: a local copy in localStorage (instant, works offline) and
// the server copy for their identity (survives a new device or cleared storage). Both are
// merged so neither side ever loses progress, saves are debounced, and improved bests go
// to the leaderboards.

import type { GameEngine } from '../game/engine'
import { BOARD_IDS, checkBoardValue, type BoardId } from '../game/leaderboards'
import {
  emptyProfile,
  mergeProfiles,
  normalizeProfile,
  raiseBests,
  type PlayerProfile,
  type PlayerSettings,
} from '../game/profile'
import { pickNewerSave, slotFor, snapshotWorld, summarize, type WorldSave } from '../game/save'
import { gameSdk } from '../sdk/freebuff-game-sdk'

const PROFILE_KEY = 'minicraft_skyward_profile_v1'
const SAVE_KEY_PREFIX = 'minicraft_skyward_save_v1:'
/** Remote world saves wait at least this long after the last one, unless forced. */
const REMOTE_SAVE_EVERY_MS = 20_000
/** fetch keepalive refuses bodies over 64 KB; bigger saves stay local until next load. */
const KEEPALIVE_LIMIT = 60_000

interface Owned<T> {
  owner: string
  value: T
}

function readLocal<T>(key: string): Owned<T> | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Owned<T>
    return parsed && typeof parsed.owner === 'string' ? parsed : null
  } catch {
    return null
  }
}

function writeLocal<T>(key: string, owner: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify({ owner, value }))
  } catch {
    // Storage full or blocked (some embedded browsers): the server copy still saves.
  }
}

function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

async function api<T>(
  method: string,
  path: string,
  body?: string,
  opts: { keepalive?: boolean; timeoutMs?: number } = {},
): Promise<T | null> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl && opts.timeoutMs ? setTimeout(() => ctrl.abort(), opts.timeoutMs) : null
  try {
    const res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...gameSdk.getAuthHeaders(),
      },
      body,
      keepalive: opts.keepalive,
      signal: ctrl?.signal,
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export class ProgressStore {
  profile: PlayerProfile = emptyProfile()
  /** Bumps whenever the profile changes (for React). */
  version = 0
  /** Bumps whenever a score reaches the server (leaderboards refetch on it). */
  scoresVersion = 0
  private listeners = new Set<() => void>()
  private ready: Promise<void> | null = null
  private owner = ''
  private remoteOk = false
  private submitted: Partial<Record<BoardId, number>> = {}
  private lastRemoteSaveAt = new Map<string, number>()
  /** Slots saved locally since their last upload. */
  private unsynced = new Set<string>()
  private profilePushTimer: ReturnType<typeof setTimeout> | null = null

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(): void {
    this.version++
    for (const fn of this.listeners) fn()
  }

  /** Loads the local profile at once, then the server one for this player, and merges them. */
  init(): Promise<void> {
    if (this.ready) return this.ready
    const local = readLocal<PlayerProfile>(PROFILE_KEY)
    if (local) {
      this.profile = normalizeProfile(local.value)
      this.emit()
    }
    this.ready = gameSdk.init().then(() => this.adoptIdentity())
    // The identity can change after start: Community's sign-in arrives late, or mid-visit.
    gameSdk.subscribe((st) => {
      const id = st.player.userId
      // Only server sessions count (guest:…, fb:… or discord:…), not the raw id Community sends first.
      const session =
        id.startsWith('guest:') || id.startsWith('fb:') || id.startsWith('discord:')
      if (this.owner && st.ready && session && id !== this.owner) {
        this.ready = this.adoptIdentity()
      }
    })
    return this.ready
  }

  /** Local copies made by this player, or by the guest just merged into this account. */
  private localIsMine(owner: string): boolean {
    return owner === this.owner || (gameSdk.mergedGuestId !== null && owner === gameSdk.mergedGuestId)
  }

  private async adoptIdentity(): Promise<void> {
    const owner = gameSdk.getState().player.userId
    this.owner = owner
    this.submitted = {}
    const local = readLocal<PlayerProfile>(PROFILE_KEY)
    const remote = await api<{ profile: unknown }>('GET', '/api/profile', undefined, { timeoutMs: 6000 })
    if (this.owner !== owner) return
    this.remoteOk = remote !== null
    const server = remote?.profile ? normalizeProfile(remote.profile) : null
    // Someone else's local progress is only claimed when this player has none on the server.
    const localUsable = local && (this.localIsMine(local.owner) || !server) ? local.value : null
    this.profile = mergeProfiles(server ?? emptyProfile(), localUsable ?? emptyProfile())
    writeLocal(PROFILE_KEY, this.owner, this.profile)
    this.emit()
    if (this.remoteOk && JSON.stringify(server) !== JSON.stringify(this.profile)) {
      void this.pushProfile()
    }
    // Bests earned while offline (or before this player had a session) reach the boards now.
    void this.submitBests()
  }

  private async whenReady(timeoutMs = 4000): Promise<void> {
    await Promise.race([this.init(), new Promise((r) => setTimeout(r, timeoutMs))])
  }

  private async pushProfile(): Promise<void> {
    if (this.profilePushTimer) {
      clearTimeout(this.profilePushTimer)
      this.profilePushTimer = null
    }
    const res = await api<{ profile: unknown }>('POST', '/api/profile', JSON.stringify(this.profile))
    if (res?.profile) {
      this.profile = mergeProfiles(this.profile, res.profile)
      writeLocal(PROFILE_KEY, this.owner, this.profile)
      this.emit()
    }
  }

  private changed(pushSoon = true): void {
    this.profile.updatedAt = Date.now()
    writeLocal(PROFILE_KEY, this.owner, this.profile)
    this.emit()
    if (pushSoon && !this.profilePushTimer) {
      this.profilePushTimer = setTimeout(() => {
        this.profilePushTimer = null
        void this.pushProfile()
      }, 3000)
    }
  }

  setSettings(patch: Partial<Omit<PlayerSettings, 'at'>>): void {
    this.profile.settings = { ...this.profile.settings, ...patch, at: Date.now() }
    this.changed()
  }

  markTutorialDone(): void {
    if (this.profile.tutorialDone) return
    this.profile.tutorialDone = true
    this.changed()
  }

  /** Raises bests from a world running in this browser. */
  recordEngine(engine: GameEngine): void {
    if (!raiseBests(this.profile, engine.mode, engine.self)) return
    this.changed()
    void this.submitBests()
  }

  /** Fetches what a world room recorded for this player. */
  async refresh(): Promise<void> {
    await this.adoptIdentity()
    this.scoresVersion++
    this.emit()
  }

  /** Sends every best the leaderboards have not seen from this session yet. */
  async submitBests(): Promise<void> {
    if (!this.owner) return
    for (const board of BOARD_IDS) {
      const value = this.profile.bests[board]
      if (checkBoardValue(board, value) === null) continue
      if ((this.submitted[board] ?? 0) >= value) continue
      this.submitted[board] = value
      const res = await gameSdk.reportScore({ board, score: value })
      if (typeof res?.best === 'number') {
        this.submitted[board] = Math.max(value, res.best)
        this.scoresVersion++
        this.emit()
      } else if (!res) {
        delete this.submitted[board]
      }
    }
  }

  /** The newest copy of a world: local or server, whichever was played longer. */
  async loadWorld(slot: string): Promise<WorldSave | null> {
    await this.whenReady()
    const local = readLocal<WorldSave>(SAVE_KEY_PREFIX + slot)
    const remote = this.owner
      ? await api<{ save: WorldSave | null }>('GET', `/api/save/${slot}`, undefined, { timeoutMs: 5000 })
      : null
    const server = remote?.save && remote.save.slot === slot ? remote.save : null
    const localSave =
      local?.value && local.value.slot === slot && (this.localIsMine(local.owner) || !server)
        ? local.value
        : null
    const best = pickNewerSave(server, localSave)
    if (best && best === localSave && remote) {
      // Played offline or the last upload never landed: bring the server up to date.
      void this.uploadWorld(best)
    }
    return best
  }

  /**
   * Saves a world locally now and to the server when due (or when forced). Returns the
   * save written.
   */
  saveWorld(engine: GameEngine, opts: { remote?: 'due' | 'now' | 'unload' } = {}): WorldSave | null {
    const slot = slotFor(engine.mode, engine.worldId)
    if (!slot) return null
    const save = snapshotWorld(engine, slot)
    writeLocal(SAVE_KEY_PREFIX + slot, this.owner, save)
    this.profile.worlds = { ...this.profile.worlds, [slot]: summarize(save) }
    this.recordEngine(engine)
    this.changed(opts.remote !== 'unload')

    const last = this.lastRemoteSaveAt.get(slot) ?? 0
    const due = Date.now() - last >= REMOTE_SAVE_EVERY_MS
    this.unsynced.add(slot)
    if (opts.remote === 'now' || opts.remote === 'unload' || (opts.remote === 'due' && due)) {
      void this.uploadWorld(save, opts.remote === 'unload')
      if (opts.remote === 'unload') {
        const body = JSON.stringify(this.profile)
        void api('POST', '/api/profile', body, { keepalive: body.length < KEEPALIVE_LIMIT })
      }
    }
    return save
  }

  private async uploadWorld(save: WorldSave, unloading = false): Promise<void> {
    if (!this.owner) return
    const body = JSON.stringify(save)
    if (unloading && body.length >= KEEPALIVE_LIMIT) return
    this.lastRemoteSaveAt.set(save.slot, Date.now())
    this.unsynced.delete(save.slot)
    const ok = await api('PUT', `/api/save/${save.slot}`, body, { keepalive: unloading })
    if (!ok) this.unsynced.add(save.slot)
  }

  /** Uploads a world that changed since its last upload once the remote interval has passed. */
  syncIfDue(engine: GameEngine): void {
    const slot = slotFor(engine.mode, engine.worldId)
    if (!slot || !this.unsynced.has(slot)) return
    if (Date.now() - (this.lastRemoteSaveAt.get(slot) ?? 0) < REMOTE_SAVE_EVERY_MS) return
    this.saveWorld(engine, { remote: 'now' })
  }

  /** Starts a world over: removes both copies and its summary. */
  async deleteWorld(slot: string): Promise<void> {
    removeLocal(SAVE_KEY_PREFIX + slot)
    const worlds = { ...this.profile.worlds }
    delete worlds[slot]
    this.profile.worlds = worlds
    writeLocal(PROFILE_KEY, this.owner, this.profile)
    this.emit()
    await this.whenReady()
    await api('DELETE', `/api/save/${slot}`)
  }
}

export const progress = new ProgressStore()
