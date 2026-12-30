// Database writes for one player's lasting progress: world saves, profile and leaderboards.
// Used by the web API for solo play and by the world rooms for shared play.

import type { BoardId } from '../../game/leaderboards'
import { mergeProfiles, type PlayerProfile } from '../../game/profile'
import type { GameDatabase } from '../database'
import { findMergedAccount, MAX_SAVES_PER_PLAYER } from './merge-guest'

export interface PlayerRecordOwner {
  playerId: string
  handle: string
  displayName: string
}

/** Who a player's scores belong to: themselves, or the account a guest was merged into. */
export async function scoreOwner<T extends PlayerRecordOwner & { authenticated: boolean }>(
  db: GameDatabase,
  player: T,
): Promise<PlayerRecordOwner> {
  if (player.authenticated) return player
  return (await findMergedAccount(db, player.playerId)) ?? player
}

/** Keeps one row per player per board holding their best. Returns that best. */
export async function recordBest(
  db: GameDatabase,
  owner: PlayerRecordOwner,
  board: BoardId,
  score: number,
  at: number,
): Promise<number> {
  await db
    .prepare(
      'INSERT INTO scores (id, player_id, handle, display_name, board, score, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET handle = excluded.handle, display_name = excluded.display_name, created_at = CASE WHEN excluded.score > scores.score THEN excluded.created_at ELSE scores.created_at END, score = MAX(scores.score, excluded.score)',
    )
    .bind(`best:${board}:${owner.playerId}`, owner.playerId, owner.handle, owner.displayName, board, score, '{}', at)
    .run()
  const best = await db
    .prepare('SELECT MAX(score) AS score FROM scores WHERE board = ? AND player_id = ?')
    .bind(board, owner.playerId)
    .first<{ score: number }>()
  return best?.score ?? score
}

function parseOrNull(text: string | undefined): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Merges progress into the stored profile: a stale copy can add progress but never remove it. */
export async function mergeStoredProfile(
  db: GameDatabase,
  owner: PlayerRecordOwner,
  incoming: unknown,
  at: number,
): Promise<PlayerProfile> {
  const row = await db
    .prepare('SELECT data FROM player_profiles WHERE player_id = ?')
    .bind(owner.playerId)
    .first<{ data: string }>()
  const merged = mergeProfiles(parseOrNull(row?.data), incoming)
  merged.updatedAt = at
  await db
    .prepare(
      'INSERT INTO player_profiles (player_id, handle, display_name, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET handle = excluded.handle, display_name = excluded.display_name, data = excluded.data, updated_at = excluded.updated_at',
    )
    .bind(owner.playerId, owner.handle, owner.displayName, JSON.stringify(merged), at)
    .run()
  return merged
}

export async function readWorldSave(
  db: GameDatabase,
  playerId: string,
  slot: string,
): Promise<unknown> {
  const row = await db
    .prepare('SELECT data FROM world_saves WHERE player_id = ? AND slot = ?')
    .bind(playerId, slot)
    .first<{ data: string }>()
  return parseOrNull(row?.data)
}

/** Stores a save unless a longer-played copy is already there, so an old tab cannot roll it back. */
export async function writeWorldSave(
  db: GameDatabase,
  playerId: string,
  slot: string,
  data: string,
  playSec: number,
  at: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      'INSERT INTO world_saves (player_id, slot, data, play_sec, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(player_id, slot) DO UPDATE SET data = excluded.data, play_sec = excluded.play_sec, updated_at = excluded.updated_at WHERE excluded.play_sec >= world_saves.play_sec',
    )
    .bind(playerId, slot, data, Math.floor(playSec), at)
    .run()
  await db
    .prepare(
      'DELETE FROM world_saves WHERE player_id = ? AND slot NOT IN (SELECT slot FROM world_saves WHERE player_id = ? ORDER BY updated_at DESC LIMIT ?)',
    )
    .bind(playerId, playerId, MAX_SAVES_PER_PLAYER)
    .run()
  return result > 0
}
