// World saves: everything needed to put a player back where they were after a reload.
// A private world (tutorial or solo) saves its edited tiles and furniture too; a shared
// world (world-main, room-XXXX) keeps its tiles on the server, so only the player's own
// state is saved for it.

import type { GameEngine } from './engine'
import { getItemDef } from './items'
import { normalizeProgress } from './levels'
import type { PlayerSeat } from './player-seat'
import { SLOT_RE, type WorldSummary } from './profile'
import { packEdits, unpackEdits } from './tile-codec'
import {
  PLANES,
  UNSTUCK_COOLDOWN_SEC,
  WORLD_SIZE,
  type ArmorTier,
  type FurnitureEntity,
  type GameMode,
  type InventoryItem,
  type PlaneId,
} from './types'

export const SAVE_VERSION = 1

export interface WorldSave {
  v: typeof SAVE_VERSION
  slot: string
  worldId: string
  mode: GameMode
  seed: number
  savedAt: number
  /** Seconds played in this world; the longer-played copy wins a merge. */
  playSec: number
  day: number
  dayTime01: number
  player: {
    plane: number
    x: number
    y: number
    hp: number
    stamina: number
    hunger: number
    score: number
    level: number
    xp: number
    unstuckCooldown?: number
    armor: ArmorTier | null
    hotbarIndex: number
    spawn: [number, number, number]
    inventory: Array<[string, number, number?, number?]>
    carrying: FurnitureEntity | null
  }
  quests: Array<[string, number, 0 | 1]>
  bossesDefeated: string[]
  frostTitanRespawnSec: number
  telemetry: {
    deepest: number
    highest: number
    laddersBuilt: number
    tilesMined: number
    tilesPlaced: number
    itemsCrafted: number
    chaptersCompleted: number
    bossesSlain: string[]
    timeToWorkbenchSec: number | null
    openedCraft: boolean
  }
  /** Private worlds only: packed tile edits against the generated world. */
  tiles?: string
  furniture?: FurnitureEntity[]
}

/** The save slot for a world, or null for runs that are not saved (Score Rush). */
export function slotFor(mode: GameMode, worldId: string): string | null {
  if (mode === 'score_rush') return null
  const place = worldId === 'tutorial-island' || worldId.startsWith('solo-') ? 'solo' : worldId
  const slot = `${mode}.${place}`
  return SLOT_RE.test(slot) ? slot : null
}

export function isPrivateSlot(slot: string): boolean {
  return slot.endsWith('.solo')
}

/** Packed tile edits against the generated world. */
export function packTiles(engine: GameEngine): string {
  return packEdits(engine.world)
}

export function unpackTiles(engine: GameEngine, packed: string): number {
  const edits = unpackEdits(packed)
  engine.world.applyDiffs(edits)
  return edits.length
}

function cleanInventory(items: InventoryItem[]): WorldSave['player']['inventory'] {
  return items
    .filter((it) => it && it.count > 0)
    .map((it) =>
      it.durability !== undefined
        ? [it.id, it.count, it.durability, it.maxDurability ?? it.durability]
        : [it.id, it.count],
    )
}

function restoreInventory(rows: WorldSave['player']['inventory']): InventoryItem[] {
  const out: InventoryItem[] = []
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'number') continue
    const def = getItemDef(row[0])
    if (!def || def.id !== row[0]) continue
    const item: InventoryItem = { id: row[0], count: Math.max(1, Math.floor(row[1])) }
    if (typeof row[2] === 'number') {
      item.durability = row[2]
      item.maxDurability = typeof row[3] === 'number' ? row[3] : def.maxDurability
    }
    out.push(item)
  }
  return out
}

export function snapshotWorld(engine: GameEngine, slot: string): WorldSave {
  const save = snapshotSeat(engine, engine.self, slot)
  if (isPrivateSlot(slot)) {
    save.tiles = packTiles(engine)
    save.furniture = copyFurniture(engine.world.furniture)
  }
  return save
}

export function copyFurniture(furniture: FurnitureEntity[]): FurnitureEntity[] {
  return furniture.map((f) => ({
    ...f,
    chestItems: f.chestItems ? f.chestItems.map((it) => ({ ...it })) : undefined,
  }))
}

/** Everything that belongs to one player, without the world around them. */
export function snapshotSeat(engine: GameEngine, seat: PlayerSeat, slot: string): WorldSave {
  const p = seat.actor
  const t = seat.telemetry
  return {
    v: SAVE_VERSION,
    slot,
    worldId: engine.worldId,
    mode: engine.mode,
    seed: engine.world.seed,
    savedAt: Date.now(),
    playSec: Math.round(seat.playSec),
    day: seat.day,
    dayTime01: Math.round(engine.dayTime01 * 1000) / 1000,
    player: {
      plane: p.alive ? p.plane : p.spawnPlane,
      x: Math.round(p.alive ? p.x : p.spawnX),
      y: Math.round(p.alive ? p.y : p.spawnY),
      hp: p.alive ? p.hp : p.maxHp,
      stamina: Math.round(p.stamina * 10) / 10,
      hunger: p.hunger,
      score: p.score,
      level: p.level,
      xp: p.xp,
      unstuckCooldown: Math.round((p.unstuckCooldown ?? 0) * 10) / 10,
      armor: p.armor,
      hotbarIndex: p.hotbarIndex,
      spawn: [p.spawnPlane, Math.round(p.spawnX), Math.round(p.spawnY)],
      inventory: cleanInventory(p.inventory),
      carrying: p.carryingFurniture ? { ...p.carryingFurniture } : null,
    },
    quests: seat.quests.map((q) => [q.id, q.progress, q.completed ? 1 : 0]),
    bossesDefeated: engine.bosses.filter((b) => b.defeated).map((b) => b.kind),
    frostTitanRespawnSec: Math.round(engine.frostTitanRespawnTimer),
    telemetry: {
      deepest: t.deepestPlaneReached,
      highest: t.highestPlaneReached,
      laddersBuilt: t.laddersBuilt,
      tilesMined: t.tilesMined,
      tilesPlaced: t.tilesPlaced,
      itemsCrafted: t.itemsCrafted,
      chaptersCompleted: t.chaptersCompleted,
      bossesSlain: [...t.bossesSlain],
      timeToWorkbenchSec: t.timeToWorkbenchSec,
      openedCraft: t.openedCraft,
    },
  }
}

function asPlane(v: unknown, fallback: PlaneId): PlaneId {
  return typeof v === 'number' && (PLANES as readonly number[]).includes(v) ? (v as PlaneId) : fallback
}

function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function saveFits(engine: GameEngine, save: WorldSave | null): save is WorldSave {
  return Boolean(
    save && save.v === SAVE_VERSION && save.mode === engine.mode && save.worldId === engine.worldId,
  )
}

/** Saved furniture made safe to place, with ids that nothing else in the world uses. */
export function restoreFurniture(engine: GameEngine, saved: FurnitureEntity[]): FurnitureEntity[] {
  return saved
    .filter((f) => f && typeof f.type === 'string')
    .map((f) => ({
      ...f,
      id: engine.nextId('f'),
      plane: asPlane(f.plane, 0),
      tx: Math.max(0, Math.min(WORLD_SIZE - 1, Math.floor(finite(f.tx, 0)))),
      ty: Math.max(0, Math.min(WORLD_SIZE - 1, Math.floor(finite(f.ty, 0)))),
      chestItems: Array.isArray(f.chestItems)
        ? restoreInventory(cleanInventory(f.chestItems))
        : undefined,
    }))
}

/** Puts a saved world back into a freshly built engine. False when the save does not fit it. */
export function restoreWorld(engine: GameEngine, save: WorldSave): boolean {
  if (!saveFits(engine, save)) return false
  if (isPrivateSlot(save.slot)) {
    if (save.seed !== engine.world.seed) return false
    if (typeof save.tiles === 'string') unpackTiles(engine, save.tiles)
    if (Array.isArray(save.furniture)) {
      engine.world.furniture = restoreFurniture(engine, save.furniture)
    }
  }
  restoreSeat(engine, engine.self, save)

  const defeated = new Set(save.bossesDefeated ?? [])
  for (const boss of engine.bosses) {
    if (defeated.has(boss.kind)) {
      boss.defeated = true
      boss.hp = 0
    }
  }
  engine.frostTitanRespawnTimer = Math.max(0, finite(save.frostTitanRespawnSec, 0))
  if (engine.mode !== 'tutorial') {
    engine.dayTime01 = Math.max(0, Math.min(0.999, finite(save.dayTime01, engine.dayTime01)))
  }
  return true
}

/** Gives a player back what they had. False when the save belongs to another world. */
export function restoreSeat(engine: GameEngine, seat: PlayerSeat, save: WorldSave | null): boolean {
  if (!saveFits(engine, save)) return false
  const p = seat.actor
  const sp = save.player
  const inventory = restoreInventory(sp.inventory ?? [])
  if (inventory.length > 0) p.inventory = inventory
  p.plane = asPlane(sp.plane, 0)
  p.x = Math.max(8, Math.min(WORLD_SIZE * 16 - 8, finite(sp.x, p.x)))
  p.y = Math.max(8, Math.min(WORLD_SIZE * 16 - 8, finite(sp.y, p.y)))
  p.prevX = p.x
  p.prevY = p.y
  p.prevPlane = p.plane
  p.hp = Math.max(1, Math.min(p.maxHp, finite(sp.hp, p.maxHp)))
  p.stamina = Math.max(0, Math.min(p.maxStamina, finite(sp.stamina, p.maxStamina)))
  p.hunger = Math.max(0, Math.min(p.maxHunger, finite(sp.hunger, p.maxHunger)))
  p.score = Math.max(0, Math.round(finite(sp.score, 0)))
  const progress = normalizeProgress(sp.level, sp.xp)
  p.level = progress.level
  p.xp = progress.xp
  p.unstuckCooldown = Math.max(0, Math.min(UNSTUCK_COOLDOWN_SEC, finite(sp.unstuckCooldown, 0)))
  p.armor = sp.armor ?? null
  p.hotbarIndex = Math.max(0, Math.min(8, Math.round(finite(sp.hotbarIndex, 0))))
  if (Array.isArray(sp.spawn)) {
    p.spawnPlane = asPlane(sp.spawn[0], 0)
    p.spawnX = finite(sp.spawn[1], p.spawnX)
    p.spawnY = finite(sp.spawn[2], p.spawnY)
  }
  p.carryingFurniture = sp.carrying && typeof sp.carrying.type === 'string'
    ? { ...sp.carrying, id: engine.nextId('f') }
    : null

  for (const [id, progress, done] of save.quests ?? []) {
    const q = seat.quests.find((c) => c.id === id)
    if (!q) continue
    q.progress = Math.max(0, Math.min(q.target, Math.round(finite(progress, 0))))
    q.completed = done === 1
  }

  const t = seat.telemetry
  const st = save.telemetry
  if (st) {
    t.deepestPlaneReached = asPlane(st.deepest, 0)
    t.highestPlaneReached = asPlane(st.highest, 0)
    t.laddersBuilt = Math.max(0, finite(st.laddersBuilt, 0))
    t.tilesMined = Math.max(0, finite(st.tilesMined, 0))
    t.tilesPlaced = Math.max(0, finite(st.tilesPlaced, 0))
    t.itemsCrafted = Math.max(0, finite(st.itemsCrafted, 0))
    t.chaptersCompleted = Math.max(0, finite(st.chaptersCompleted, 0))
    t.bossesSlain = Array.isArray(st.bossesSlain) ? st.bossesSlain.filter((s) => typeof s === 'string') : []
    t.timeToWorkbenchSec = typeof st.timeToWorkbenchSec === 'number' ? st.timeToWorkbenchSec : null
    t.openedCraft = st.openedCraft === true
  }

  seat.day = Math.max(0, Math.round(finite(save.day, 0)))
  seat.playSec = Math.max(0, finite(save.playSec, 0))
  engine.syncMobLevels()
  return true
}

export function summarize(save: WorldSave): WorldSummary {
  return {
    day: save.day,
    score: save.player.score,
    plane: save.player.plane,
    playSec: save.playSec,
    savedAt: save.savedAt,
  }
}

/** Which of two copies of the same world to keep: the one played longer, then the newer. */
export function pickNewerSave(a: WorldSave | null, b: WorldSave | null): WorldSave | null {
  if (!a) return b
  if (!b) return a
  if (b.playSec !== a.playSec) return b.playSec > a.playSec ? b : a
  return b.savedAt > a.savedAt ? b : a
}
