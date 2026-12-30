// Carries a guest's progress over to the Freebuff or Discord account they sign in with, once.
// Profiles merge (bests only go up), each world keeps the longer-played copy, and the
// guest's leaderboard bests move to the account so one person is one row on a board.

import { mergeProfiles } from '../../game/profile'
import type { GameDatabase, SqlStatement } from '../database'

export interface AccountIdentity {
  playerId: string
  handle: string
  displayName: string
}

export const MAX_SAVES_PER_PLAYER = 16

/** The account a merged guest now posts scores for, or null. */
export async function findMergedAccount(
  db: GameDatabase,
  guestId: string,
): Promise<AccountIdentity | null> {
  if (!guestId.startsWith('guest:')) return null
  const row = await db
    .prepare('SELECT account_id, account_handle, account_name FROM guest_merges WHERE guest_id = ?')
    .bind(guestId)
    .first<{ account_id: string; account_handle: string; account_name: string }>()
  return row
    ? { playerId: row.account_id, handle: row.account_handle, displayName: row.account_name }
    : null
}

/**
 * Merges `guestId` into `account`. Returns false when this guest was merged before.
 * Every write runs in one transaction, led by the guest_merges insert, so a second merge
 * racing this one fails as a whole instead of applying twice.
 */
export async function mergeGuestIntoAccount(
  db: GameDatabase,
  guestId: string,
  account: AccountIdentity,
  nowMs: number,
): Promise<boolean> {
  const isAccount = account.playerId.startsWith('fb:') || account.playerId.startsWith('discord:')
  if (!guestId.startsWith('guest:') || !isAccount) return false
  if (await findMergedAccount(db, guestId)) return false

  const writes: SqlStatement[] = [
    db
      .prepare(
        'INSERT INTO guest_merges (guest_id, account_id, account_handle, account_name, merged_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(guestId, account.playerId, account.handle, account.displayName, nowMs),
  ]

  // Profile: the better of both sides.
  const profiles = await db
    .prepare('SELECT player_id, data FROM player_profiles WHERE player_id IN (?, ?)')
    .bind(guestId, account.playerId)
    .all<{ player_id: string; data: string }>()
  const parse = (id: string) => {
    const row = profiles.find((r) => r.player_id === id)
    try {
      return row ? JSON.parse(row.data) : null
    } catch {
      return null
    }
  }
  const guestProfile = parse(guestId)
  if (guestProfile) {
    const merged = mergeProfiles(parse(account.playerId), guestProfile)
    merged.updatedAt = nowMs
    writes.push(
      db
        .prepare(
          'INSERT INTO player_profiles (player_id, handle, display_name, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        )
        .bind(account.playerId, account.handle, account.displayName, JSON.stringify(merged), nowMs),
    )
  }

  // Worlds: copy each guest world the account has not played longer.
  const saves = await db
    .prepare('SELECT player_id, slot, data, play_sec FROM world_saves WHERE player_id IN (?, ?)')
    .bind(guestId, account.playerId)
    .all<{ player_id: string; slot: string; data: string; play_sec: number }>()
  for (const g of saves.filter((r) => r.player_id === guestId)) {
    const mine = saves.find((r) => r.player_id === account.playerId && r.slot === g.slot)
    if (mine && mine.play_sec >= g.play_sec) continue
    writes.push(
      db
        .prepare(
          'INSERT INTO world_saves (player_id, slot, data, play_sec, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(player_id, slot) DO UPDATE SET data = excluded.data, play_sec = excluded.play_sec, updated_at = excluded.updated_at',
        )
        .bind(account.playerId, g.slot, g.data, g.play_sec, nowMs),
    )
  }
  writes.push(
    db
      .prepare(
        'DELETE FROM world_saves WHERE player_id = ? AND slot NOT IN (SELECT slot FROM world_saves WHERE player_id = ? ORDER BY updated_at DESC LIMIT ?)',
      )
      .bind(account.playerId, account.playerId, MAX_SAVES_PER_PLAYER),
  )

  // Scores: the account keeps the better best on every board; the guest's rows go.
  const bests = await db
    .prepare('SELECT board, MAX(score) AS score, MIN(created_at) AS created_at FROM scores WHERE player_id = ? GROUP BY board')
    .bind(guestId)
    .all<{ board: string; score: number; created_at: number }>()
  for (const b of bests) {
    writes.push(
      db
        .prepare(
          'INSERT INTO scores (id, player_id, handle, display_name, board, score, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET created_at = CASE WHEN excluded.score > scores.score THEN excluded.created_at ELSE scores.created_at END, score = MAX(scores.score, excluded.score)',
        )
        .bind(
          `best:${b.board}:${account.playerId}`,
          account.playerId,
          account.handle,
          account.displayName,
          b.board,
          b.score,
          '{}',
          b.created_at,
        ),
    )
  }
  writes.push(db.prepare('DELETE FROM scores WHERE player_id = ?').bind(guestId))

  try {
    await db.transaction(writes)
  } catch {
    // Another request merged this guest first.
    return false
  }
  return true
}
