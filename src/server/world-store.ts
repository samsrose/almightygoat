// Keeps shared worlds and the players in them in the database. Rooms are the only writers.

import type { GameEngine } from '../game/engine'
import { checkBoardValue } from '../game/leaderboards'
import type { PlayerSeat } from '../game/player-seat'
import { emptyProfile, normalizeProfile, raiseBests } from '../game/profile'
import {
  copyFurniture,
  restoreFurniture,
  slotFor,
  snapshotSeat,
  summarize,
  type WorldSave,
} from '../game/save'
import { CHUNK_SIZE, type FurnitureEntity, type PlaneId, type TileDiff, type TileId } from '../game/types'
import type { SharedMode } from '../net/room-protocol'
import type { SessionPlayer } from './api/index'
import {
  mergeStoredProfile,
  readWorldSave,
  recordBest,
  scoreOwner,
  writeWorldSave,
} from './api/player-records'
import type { GameDatabase, SqlStatement } from './database'

interface StoredWorldState {
  furniture: FurnitureEntity[]
  dayTime01: number
}

/** Where a world's blocks live, or null for Score Rush, which starts fresh every time. */
export function worldKey(worldId: string, mode: SharedMode): string | null {
  if (mode === 'score_rush') return null
  // Survival keeps the plain id it has always used, so existing worlds carry on.
  return mode === 'survival' ? worldId : `${mode}:${worldId}`
}

export class WorldStore {
  constructor(private readonly db: GameDatabase) {}

  async loadWorld(key: string, engine: GameEngine): Promise<void> {
    await this.db
      .prepare(
        'INSERT OR IGNORE INTO worlds (id, seed, mode, revision, players_online, updated_at) VALUES (?, ?, ?, 0, 1, ?)',
      )
      .bind(key, engine.world.seed, engine.mode, Date.now())
      .run()
    engine.world.applyDiffs(await this.readTiles(key))

    const row = await this.db
      .prepare('SELECT data FROM world_state WHERE world_id = ?')
      .bind(key)
      .first<{ data: string }>()
    if (!row) return
    const state = JSON.parse(row.data) as StoredWorldState
    engine.world.furniture = restoreFurniture(engine, state.furniture)
    engine.dayTime01 = state.dayTime01
  }

  private async readTiles(key: string): Promise<TileDiff[]> {
    const chunks = await this.db
      .prepare('SELECT plane, chunk_x, chunk_y, patches FROM world_chunks WHERE world_id = ?')
      .bind(key)
      .all<{ plane: PlaneId; chunk_x: number; chunk_y: number; patches: string }>()
    return chunks.flatMap((row) =>
      Object.entries(JSON.parse(row.patches) as Record<string, TileId>).map(([index, tile]) => ({
        plane: row.plane,
        tx: row.chunk_x * CHUNK_SIZE + (Number(index) % CHUNK_SIZE),
        ty: row.chunk_y * CHUNK_SIZE + Math.floor(Number(index) / CHUNK_SIZE),
        tile,
      })),
    )
  }

  /** Adds tile edits to the stored chunks they fall in. */
  async saveTiles(key: string, edits: TileDiff[]): Promise<void> {
    if (edits.length === 0) return
    const chunks = new Map<string, TileDiff[]>()
    for (const edit of edits) {
      const id = [edit.plane, Math.floor(edit.tx / CHUNK_SIZE), Math.floor(edit.ty / CHUNK_SIZE)].join(':')
      const chunk = chunks.get(id)
      if (chunk) chunk.push(edit)
      else chunks.set(id, [edit])
    }

    const at = Date.now()
    const writes: SqlStatement[] = []
    for (const [id, chunkEdits] of chunks) {
      const [plane, cx, cy] = id.split(':').map(Number)
      const row = await this.db
        .prepare('SELECT patches FROM world_chunks WHERE world_id = ? AND plane = ? AND chunk_x = ? AND chunk_y = ?')
        .bind(key, plane, cx, cy)
        .first<{ patches: string }>()
      const patches: Record<string, number> = row ? JSON.parse(row.patches) : {}
      for (const { tx, ty, tile } of chunkEdits) {
        patches[(ty % CHUNK_SIZE) * CHUNK_SIZE + (tx % CHUNK_SIZE)] = tile
      }
      writes.push(
        this.db
          .prepare(
            'INSERT INTO world_chunks (world_id, plane, chunk_x, chunk_y, patches, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(world_id, plane, chunk_x, chunk_y) DO UPDATE SET patches = excluded.patches, updated_at = excluded.updated_at',
          )
          .bind(key, plane, cx, cy, JSON.stringify(patches), at),
      )
    }
    writes.push(
      this.db.prepare('UPDATE worlds SET revision = revision + 1, updated_at = ? WHERE id = ?').bind(at, key),
    )
    await this.db.transaction(writes)
  }

  /** Furniture (with chest contents) and the time of day. */
  async saveState(key: string, engine: GameEngine): Promise<void> {
    const state: StoredWorldState = {
      furniture: copyFurniture(engine.world.furniture),
      dayTime01: engine.dayTime01,
    }
    await this.db
      .prepare(
        'INSERT INTO world_state (world_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(world_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      )
      .bind(key, JSON.stringify(state), Date.now())
      .run()
  }

  /** What a player had in this world last time, if they have been here before. */
  async readPlayer(engine: GameEngine, player: SessionPlayer): Promise<WorldSave | null> {
    const slot = slotFor(engine.mode, engine.worldId)
    return slot ? ((await readWorldSave(this.db, player.playerId, slot)) as WorldSave | null) : null
  }

  /** Saves a player's belongings, and raises their profile and leaderboard bests. */
  async savePlayer(engine: GameEngine, seat: PlayerSeat, player: SessionPlayer): Promise<void> {
    const at = Date.now()
    const gains = emptyProfile()
    const slot = slotFor(engine.mode, engine.worldId)
    if (slot) {
      const save = snapshotSeat(engine, seat, slot)
      await writeWorldSave(this.db, player.playerId, slot, JSON.stringify(save), save.playSec, at)
      gains.worlds[slot] = summarize(save)
    }
    raiseBests(gains, engine.mode, seat)
    const profile = await mergeStoredProfile(this.db, player, normalizeProfile(gains), at)

    const owner = await scoreOwner(this.db, player)
    for (const board of ['global', 'score_rush', 'depth', 'days'] as const) {
      const value = checkBoardValue(board, gains.bests[board])
      if (value !== null) await recordBest(this.db, owner, board, value, at)
    }
    // Bosses add up across worlds, so this board takes the merged total.
    const bosses = checkBoardValue('bosses', profile.bossesDefeated.length)
    if (bosses !== null && gains.bossesDefeated.length > 0) {
      await recordBest(this.db, owner, 'bosses', bosses, at)
    }
  }
}
