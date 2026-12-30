// A player's progress across worlds: bests, bosses, tutorial, settings and a summary of
// each saved world. Shared by the client and the server so both merge it the same way:
// every merge keeps the better of the two, so neither side can lose progress.

import { BOARD_IDS, type BoardId } from './leaderboards'
import type { PlayerSeat } from './player-seat'
import type { GameMode } from './types'

export const PROFILE_VERSION = 1
export const MAX_WORLD_SLOTS = 16
const BOSS_KINDS = ['air_wizard', 'obsidian_knight', 'magma_wyrm', 'frost_titan'] as const
/** `tutorial.solo`, `survival.solo`, `creative.world-main`, `survival.room-K7M2`, ... */
export const SLOT_RE = /^(tutorial|survival|creative)\.(solo|world-[a-z0-9-]{2,24}|room-[A-Z0-9]{4,8})$/

export interface WorldSummary {
  day: number
  score: number
  plane: number
  playSec: number
  savedAt: number
}

export interface PlayerSettings {
  theme: 'dark' | 'light'
  muted: boolean
  music: boolean
  /** When these settings were last changed; the newer set wins a merge. */
  at: number
}

export interface PlayerProfile {
  v: typeof PROFILE_VERSION
  updatedAt: number
  tutorialDone: boolean
  bests: Record<BoardId, number>
  bossesDefeated: string[]
  settings: PlayerSettings
  worlds: Record<string, WorldSummary>
}

export function emptyProfile(): PlayerProfile {
  return {
    v: PROFILE_VERSION,
    updatedAt: 0,
    tutorialDone: false,
    bests: { global: 0, score_rush: 0, bosses: 0, depth: 0, days: 0 },
    bossesDefeated: [],
    settings: { theme: 'dark', muted: false, music: true, at: 0 },
    worlds: {},
  }
}

function num(value: unknown, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : min
}

/** Turns anything (old data, another client's JSON) into a well-formed profile. */
export function normalizeProfile(raw: unknown): PlayerProfile {
  const out = emptyProfile()
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  out.updatedAt = num(r.updatedAt, 0, Number.MAX_SAFE_INTEGER)
  out.tutorialDone = r.tutorialDone === true
  const bests = (r.bests ?? {}) as Record<string, unknown>
  for (const id of BOARD_IDS) out.bests[id] = num(bests[id], 0, 2_000_000)
  if (Array.isArray(r.bossesDefeated)) {
    out.bossesDefeated = BOSS_KINDS.filter((k) => (r.bossesDefeated as unknown[]).includes(k))
  }
  const s = (r.settings ?? {}) as Record<string, unknown>
  out.settings = {
    theme: s.theme === 'light' ? 'light' : 'dark',
    muted: s.muted === true,
    music: s.music !== false,
    at: num(s.at, 0, Number.MAX_SAFE_INTEGER),
  }
  const worlds = (r.worlds ?? {}) as Record<string, unknown>
  for (const [slot, w] of Object.entries(worlds)) {
    if (!SLOT_RE.test(slot) || !w || typeof w !== 'object') continue
    const ws = w as Record<string, unknown>
    out.worlds[slot] = {
      day: num(ws.day, 0, 1_000_000),
      score: num(ws.score, 0, 100_000_000),
      plane: num(ws.plane, -5, 3),
      playSec: num(ws.playSec, 0, 100_000_000),
      savedAt: num(ws.savedAt, 0, Number.MAX_SAFE_INTEGER),
    }
  }
  out.worlds = trimWorlds(out.worlds)
  return out
}

function trimWorlds(worlds: Record<string, WorldSummary>): Record<string, WorldSummary> {
  const entries = Object.entries(worlds)
  if (entries.length <= MAX_WORLD_SLOTS) return worlds
  entries.sort((a, b) => b[1].savedAt - a[1].savedAt)
  return Object.fromEntries(entries.slice(0, MAX_WORLD_SLOTS))
}

/** Keeps the better of everything: higher bests, every boss, newer settings, longer-played worlds. */
export function mergeProfiles(aRaw: unknown, bRaw: unknown): PlayerProfile {
  const a = normalizeProfile(aRaw)
  const b = normalizeProfile(bRaw)
  const out = emptyProfile()
  out.updatedAt = Math.max(a.updatedAt, b.updatedAt)
  out.tutorialDone = a.tutorialDone || b.tutorialDone
  for (const id of BOARD_IDS) out.bests[id] = Math.max(a.bests[id], b.bests[id])
  out.bossesDefeated = BOSS_KINDS.filter(
    (k) => a.bossesDefeated.includes(k) || b.bossesDefeated.includes(k),
  )
  out.bests.bosses = Math.max(out.bests.bosses, out.bossesDefeated.length)
  out.settings = b.settings.at > a.settings.at ? b.settings : a.settings
  const worlds: Record<string, WorldSummary> = { ...a.worlds }
  for (const [slot, w] of Object.entries(b.worlds)) {
    const cur = worlds[slot]
    if (!cur || w.playSec > cur.playSec || (w.playSec === cur.playSec && w.savedAt > cur.savedAt)) {
      worlds[slot] = w
    }
  }
  out.worlds = trimWorlds(worlds)
  return out
}

/** Raises a profile's bests from a run. Creative worlds count for nothing. True when any rose. */
export function raiseBests(profile: PlayerProfile, mode: GameMode, seat: PlayerSeat): boolean {
  if (mode === 'creative') return false
  let gained = false
  const raise = (board: BoardId, value: number) => {
    if (value <= profile.bests[board]) return
    profile.bests[board] = value
    gained = true
  }
  if (mode === 'survival') {
    raise('global', seat.actor.score)
    raise('days', seat.day)
  }
  if (mode === 'score_rush' && seat.scoreRushDone) raise('score_rush', seat.scoreRushFinalScore)
  raise('depth', -seat.telemetry.deepestPlaneReached)
  for (const kind of seat.telemetry.bossesSlain) {
    if (!profile.bossesDefeated.includes(kind)) {
      profile.bossesDefeated = [...profile.bossesDefeated, kind]
      gained = true
    }
  }
  raise('bosses', profile.bossesDefeated.length)
  return gained
}
