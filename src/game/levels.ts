/** Player leveling: hostile kills grant XP that grows with the killer's level. */

export const MIN_PLAYER_LEVEL = 1
export const MAX_PLAYER_LEVEL = 9
export const BOSS_LEVEL = 10
/** XP from a hostile kill at level 1. Later levels add 2, then 3, then 4, and so on. */
export const XP_PER_HOSTILE_KILL = 5
/** Sky +2 and Citadel +3 open at this player level. */
export const SKY_PLANE_LEVEL = 5
/** Abyss -5, home of the final boss, opens at this player level. */
export const ABYSS_PLANE_LEVEL = 9

/**
 * Level needed to enter a plane.
 * Cave -1 needs 1, Cave -2 needs 2, through Dungeon -4.
 * Surface and Roof +1 stay open. Sky needs 5. Abyss -5 needs 9.
 */
export function requiredLevelForPlane(plane: number): number {
  if (plane >= 2) return SKY_PLANE_LEVEL
  if (plane <= -5) return ABYSS_PLANE_LEVEL
  if (plane < 0) return -plane
  return MIN_PLAYER_LEVEL
}

/** True when traveling onto a gated plane. Climbing back toward the surface is free. */
export function planeTravelNeedsLevel(fromPlane: number, toPlane: number): boolean {
  if (toPlane < 0 && toPlane < fromPlane) return true
  if (toPlane >= 2 && toPlane > fromPlane) return true
  return false
}

/** Kills needed to leave the given level. Level 1 needs 10 kills, level 8 needs 45. */
export function killsToAdvance(level: number): number {
  const current = clampLevel(level)
  if (current >= MAX_PLAYER_LEVEL) return 0
  return 5 * (current + 1)
}

/**
 * XP from one hostile kill at the given player level.
 * Level 1 gives 5, level 2 gives 7, level 3 gives 10.
 */
export function xpForHostileKill(level: number): number {
  const current = clampLevel(level)
  let xp = XP_PER_HOSTILE_KILL
  for (let next = 2; next <= current; next++) xp += next
  return xp
}

/** XP needed to leave the given level. Level 9 is the cap, so it returns 0. */
export function xpToNext(level: number): number {
  return killsToAdvance(level) * xpForHostileKill(level)
}

export function clampLevel(level: unknown): number {
  const n = typeof level === 'number' && Number.isFinite(level) ? Math.round(level) : MIN_PLAYER_LEVEL
  return Math.max(MIN_PLAYER_LEVEL, Math.min(MAX_PLAYER_LEVEL, n))
}

export function clampXp(level: number, xp: unknown): number {
  const current = clampLevel(level)
  if (current >= MAX_PLAYER_LEVEL) return 0
  const n = typeof xp === 'number' && Number.isFinite(xp) ? Math.round(xp) : 0
  return Math.max(0, Math.min(xpToNext(current) - 1, n))
}

export interface LevelProgress {
  level: number
  xp: number
  leveled: boolean
}

/** Adds XP and rolls leftover progress into later levels, stopping at the cap. */
export function applyXp(level: number, xp: number, gained: number): LevelProgress {
  let nextLevel = clampLevel(level)
  let nextXp = clampXp(nextLevel, xp)
  const startLevel = nextLevel
  let remaining = typeof gained === 'number' && Number.isFinite(gained) ? Math.max(0, Math.round(gained)) : 0

  while (remaining > 0 && nextLevel < MAX_PLAYER_LEVEL) {
    const need = xpToNext(nextLevel) - nextXp
    if (remaining < need) {
      nextXp += remaining
      remaining = 0
      break
    }
    remaining -= need
    nextLevel += 1
    nextXp = 0
  }

  if (nextLevel >= MAX_PLAYER_LEVEL) {
    nextLevel = MAX_PLAYER_LEVEL
    nextXp = 0
  }

  return { level: nextLevel, xp: nextXp, leveled: nextLevel > startLevel }
}

/** Restores a saved pair, rolling extra XP forward if a save is ahead of the table. */
export function normalizeProgress(level: unknown, xp: unknown): { level: number; xp: number } {
  const startLevel = clampLevel(level)
  const startXp = typeof xp === 'number' && Number.isFinite(xp) ? Math.max(0, Math.round(xp)) : 0
  const applied = applyXp(startLevel, 0, startXp)
  return { level: applied.level, xp: applied.xp }
}

/** 0..1 fill for the HUD bar. Level 9 is always full. */
export function xpProgress01(level: number, xp: number): number {
  const current = clampLevel(level)
  if (current >= MAX_PLAYER_LEVEL) return 1
  const need = xpToNext(current)
  if (need <= 0) return 1
  return Math.max(0, Math.min(1, clampXp(current, xp) / need))
}
