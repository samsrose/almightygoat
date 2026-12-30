import {
  CHUNK_SIZE,
  PLANE_META,
  PLANES,
  TileId,
  WORLD_SIZE,
  type FurnitureEntity,
  type PlaneId,
  type TileDiff,
} from './types'
import {
  generateTutorialWorld,
  generateWorld,
  type GeneratedWorldData,
} from './worldgen'

export function isSolidTile(tile: TileId, inBoat = false, lavaResist = false): boolean {
  switch (tile) {
    case TileId.VOID:
    case TileId.ROCK:
    case TileId.HARD_ROCK:
    case TileId.TREE_OAK:
    case TileId.TREE_PINE:
    case TileId.CACTUS:
    case TileId.CLOUD_WALL:
    case TileId.THUNDER_CRYSTAL:
    case TileId.COAL_ORE:
    case TileId.IRON_ORE:
    case TileId.GOLD_ORE:
    case TileId.LAPIS_ORE:
    case TileId.GEM_ORE:
    case TileId.DUNGEON_WALL:
    case TileId.OBSIDIAN_ORE:
    case TileId.MYTHRIL_ORE:
    case TileId.STARSTEEL_ORE:
    case TileId.WOOD_WALL:
    case TileId.STONE_WALL:
    case TileId.OBSIDIAN_WALL:
    case TileId.RAILING:
    case TileId.DOOR_CLOSED:
      return true
    case TileId.WATER:
    case TileId.DEEP_WATER:
      return !inBoat
    case TileId.LAVA:
      return !lavaResist
    default:
      return false
  }
}

export function isWaterTile(tile: TileId): boolean {
  return tile === TileId.WATER || tile === TileId.DEEP_WATER
}

export function getTileLightRadius(tile: TileId): number {
  if (tile === TileId.TORCH_TILE) return 4.6
  if (tile === TileId.LAVA) return 3.6
  if (tile === TileId.THUNDER_CRYSTAL) return 3.2
  return 0
}

export interface TileMineInfo {
  hp: number
  toolPreferred: 'pickaxe' | 'axe' | 'shovel' | 'any'
  minTier: number
  dropId: string
  dropCount: number
  bonusDropId?: string
  bonusChance?: number
  becomes: TileId
  score: number
}

export function getTileMineInfo(tile: TileId, plane: PlaneId): TileMineInfo | null {
  const ground: TileId =
    plane >= 1
      ? plane >= 2
        ? TileId.CLOUD
        : TileId.VOID
      : plane === 0
        ? TileId.GRASS
        : plane === -4
          ? TileId.DUNGEON_FLOOR
          : plane === -5
            ? TileId.ABYSS_FLOOR
            : TileId.CAVE_FLOOR

  switch (tile) {
    case TileId.TREE_OAK:
      return { hp: 8, toolPreferred: 'axe', minTier: 0, dropId: 'wood', dropCount: 2, bonusDropId: 'apple', bonusChance: 0.18, becomes: TileId.GRASS, score: 8 }
    case TileId.TREE_PINE:
      return { hp: 9, toolPreferred: 'axe', minTier: 0, dropId: 'wood', dropCount: 2, becomes: TileId.GRASS, score: 9 }
    case TileId.CACTUS:
      return { hp: 6, toolPreferred: 'axe', minTier: 0, dropId: 'apple', dropCount: 1, becomes: TileId.SAND, score: 6 }
    case TileId.FLOWER:
      return { hp: 2, toolPreferred: 'any', minTier: 0, dropId: 'wheat', dropCount: 1, becomes: TileId.GRASS, score: 3 }
    case TileId.WHEAT_3:
      return { hp: 2, toolPreferred: 'any', minTier: 0, dropId: 'wheat', dropCount: 2, becomes: TileId.FARMLAND, score: 10 }
    case TileId.ROCK:
      return { hp: 10, toolPreferred: 'pickaxe', minTier: 0, dropId: 'stone', dropCount: 2, becomes: ground === TileId.GRASS ? TileId.DIRT : ground, score: 10 }
    case TileId.HARD_ROCK:
      return { hp: 26, toolPreferred: 'pickaxe', minTier: 4, dropId: 'stone', dropCount: 2, becomes: ground, score: 25 }
    case TileId.COAL_ORE:
      return { hp: 12, toolPreferred: 'pickaxe', minTier: 1, dropId: 'coal', dropCount: 2, becomes: TileId.CAVE_FLOOR, score: 15 }
    case TileId.IRON_ORE:
      return { hp: 16, toolPreferred: 'pickaxe', minTier: 2, dropId: 'iron_ore', dropCount: 1, becomes: TileId.CAVE_FLOOR, score: 24 }
    case TileId.GOLD_ORE:
      return { hp: 22, toolPreferred: 'pickaxe', minTier: 3, dropId: 'gold_ore', dropCount: 1, becomes: TileId.CAVE_FLOOR, score: 36 }
    case TileId.LAPIS_ORE:
      return { hp: 20, toolPreferred: 'pickaxe', minTier: 3, dropId: 'lapis', dropCount: 1, becomes: TileId.CAVE_FLOOR, score: 32 }
    case TileId.GEM_ORE:
      return { hp: 28, toolPreferred: 'pickaxe', minTier: 4, dropId: 'gem', dropCount: 1, becomes: TileId.CAVE_FLOOR, score: 55 }
    case TileId.OBSIDIAN_ORE:
      return { hp: 36, toolPreferred: 'pickaxe', minTier: 5, dropId: 'obsidian_shard', dropCount: 1, becomes: TileId.DUNGEON_FLOOR, score: 80 }
    case TileId.MYTHRIL_ORE:
      return { hp: 42, toolPreferred: 'pickaxe', minTier: 5, dropId: 'mythril_bar', dropCount: 1, becomes: TileId.ABYSS_FLOOR, score: 100 }
    case TileId.STARSTEEL_ORE:
      return { hp: 50, toolPreferred: 'pickaxe', minTier: 6, dropId: 'starsteel_bar', dropCount: 1, becomes: TileId.ABYSS_FLOOR, score: 140 }
    case TileId.THUNDER_CRYSTAL:
      return { hp: 28, toolPreferred: 'pickaxe', minTier: 4, dropId: 'thunder_crystal', dropCount: 1, becomes: TileId.CLOUD, score: 75 }
    case TileId.CLOUD_WALL:
      return { hp: 10, toolPreferred: 'pickaxe', minTier: 1, dropId: 'cloth', dropCount: 1, becomes: TileId.CLOUD, score: 12 }
    case TileId.WOOD_WALL:
      return { hp: 10, toolPreferred: 'axe', minTier: 0, dropId: 'wood_wall_item', dropCount: 1, becomes: ground, score: 4 }
    case TileId.STONE_WALL:
      return { hp: 16, toolPreferred: 'pickaxe', minTier: 1, dropId: 'stone_wall_item', dropCount: 1, becomes: ground, score: 5 }
    case TileId.OBSIDIAN_WALL:
      return { hp: 32, toolPreferred: 'pickaxe', minTier: 5, dropId: 'obsidian_wall_item', dropCount: 1, becomes: ground, score: 10 }
    case TileId.RAILING:
      return { hp: 6, toolPreferred: 'axe', minTier: 0, dropId: 'railing_item', dropCount: 1, becomes: TileId.WOOD_FLOOR, score: 3 }
    case TileId.DOOR_CLOSED:
    case TileId.DOOR_OPEN:
      return { hp: 8, toolPreferred: 'axe', minTier: 0, dropId: 'door_item', dropCount: 1, becomes: TileId.WOOD_FLOOR, score: 3 }
    case TileId.TORCH_TILE:
      return { hp: 2, toolPreferred: 'any', minTier: 0, dropId: 'torch', dropCount: 1, becomes: ground, score: 2 }
    case TileId.LADDER_UP:
      return { hp: 8, toolPreferred: 'axe', minTier: 0, dropId: 'ladder_item', dropCount: 1, becomes: ground, score: 2 }
    default:
      return null
  }
}

export class MultiPlaneWorld {
  readonly seed: number
  readonly generated: GeneratedWorldData
  private planes: Record<PlaneId, Uint8Array>
  /** Sparse tile-diff map keyed by `${plane}:${chunkX}:${chunkY}` -> Map<localIdx, TileId> */
  private chunkDiffs = new Map<string, Map<number, TileId>>()
  private chunkRevs = new Map<string, number>()
  private tileDamage = new Map<string, number>()
  furniture: FurnitureEntity[] = []
  revision = 0

  constructor(seedInput: string | number = 4205, isTutorial = false) {
    this.generated = isTutorial ? generateTutorialWorld() : generateWorld(seedInput)
    this.seed = this.generated.seed
    this.planes = {} as Record<PlaneId, Uint8Array>
    for (const p of PLANES) {
      this.planes[p] = new Uint8Array(this.generated.planes[p])
    }
    this.furniture = this.generated.starterFurniture.map((f) => ({
      ...f,
      chestItems: f.chestItems ? f.chestItems.map((it) => ({ ...it })) : undefined,
    }))
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < WORLD_SIZE && ty < WORLD_SIZE
  }

  getTile(plane: PlaneId, tx: number, ty: number): TileId {
    if (!this.inBounds(tx, ty)) return TileId.HARD_ROCK
    return this.planes[plane][ty * WORLD_SIZE + tx] as TileId
  }

  setTile(plane: PlaneId, tx: number, ty: number, tile: TileId): TileDiff | null {
    if (!this.inBounds(tx, ty)) return null
    const idx = ty * WORLD_SIZE + tx
    if (this.planes[plane][idx] === tile) return null
    this.planes[plane][idx] = tile
    this.tileDamage.delete(`${plane}:${tx}:${ty}`)
    const cx = Math.floor(tx / CHUNK_SIZE)
    const cy = Math.floor(ty / CHUNK_SIZE)
    const chunkKey = `${plane}:${cx}:${cy}`
    const localIdx = (ty % CHUNK_SIZE) * CHUNK_SIZE + (tx % CHUNK_SIZE)
    let bucket = this.chunkDiffs.get(chunkKey)
    if (!bucket) {
      bucket = new Map()
      this.chunkDiffs.set(chunkKey, bucket)
    }
    bucket.set(localIdx, tile)
    this.revision++
    this.chunkRevs.set(chunkKey, this.revision)
    // Also mark adjacent chunks dirty when editing a border tile so rounded auto-borders re-bake!
    const lx = tx % CHUNK_SIZE
    const ly = ty % CHUNK_SIZE
    if (lx === 0 && cx > 0) this.chunkRevs.set(`${plane}:${cx - 1}:${cy}`, this.revision)
    if (lx === CHUNK_SIZE - 1) this.chunkRevs.set(`${plane}:${cx + 1}:${cy}`, this.revision)
    if (ly === 0 && cy > 0) this.chunkRevs.set(`${plane}:${cx}:${cy - 1}`, this.revision)
    if (ly === CHUNK_SIZE - 1) this.chunkRevs.set(`${plane}:${cx}:${cy + 1}`, this.revision)
    return { plane, tx, ty, tile, rev: this.revision }
  }

  getChunkRevision(plane: PlaneId, cx: number, cy: number): number {
    return this.chunkRevs.get(`${plane}:${cx}:${cy}`) ?? 0
  }

  damageTile(
    plane: PlaneId,
    tx: number,
    ty: number,
    amount: number,
    maxHp: number,
  ): { broken: boolean; progress: number } {
    const key = `${plane}:${tx}:${ty}`
    const next = (this.tileDamage.get(key) ?? 0) + amount
    if (next >= maxHp) {
      this.tileDamage.delete(key)
      return { broken: true, progress: 1 }
    }
    this.tileDamage.set(key, next)
    return { broken: false, progress: next / maxHp }
  }

  setTileDamage(plane: PlaneId, tx: number, ty: number, damage: number): void {
    const key = `${plane}:${tx}:${ty}`
    if (damage > 0) this.tileDamage.set(key, damage)
    else this.tileDamage.delete(key)
  }

  getTileDamageRatio(plane: PlaneId, tx: number, ty: number): number {
    const dmg = this.tileDamage.get(`${plane}:${tx}:${ty}`)
    if (!dmg) return 0
    const info = getTileMineInfo(this.getTile(plane, tx, ty), plane)
    if (!info) return 0
    return Math.min(1, dmg / info.hp)
  }

  /**
   * Signature Vertical Multi-Plane Ladder placement:
   * Places LADDER_UP on `plane` and automatically builds LADDER_DOWN + safe wooden landing deck on `plane + 1`!
   */
  placeVerticalLadder(plane: PlaneId, tx: number, ty: number): TileDiff[] {
    if (plane >= 3 || plane < 0) return []
    const above = (plane + 1) as PlaneId
    const diffs: TileDiff[] = []
    const d1 = this.setTile(plane, tx, ty, TileId.LADDER_UP)
    if (d1) diffs.push(d1)
    const d2 = this.setTile(above, tx, ty, TileId.LADDER_DOWN)
    if (d2) diffs.push(d2)
    // Build a 3x3 safe landing deck on the elevated plane where VOID exists
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue
        if (this.getTile(above, tx + dx, ty + dy) === TileId.VOID) {
          const d = this.setTile(above, tx + dx, ty + dy, TileId.WOOD_FLOOR)
          if (d) diffs.push(d)
        }
      }
    }
    return diffs
  }

  /** Allows expanding Plane +1/+2/+3 floors/railings/scaffolds over VOID when adjacent to any non-VOID tile. */
  canPlaceTileAt(plane: PlaneId, tx: number, ty: number, tile: TileId): boolean {
    if (!this.inBounds(tx, ty)) return false
    const current = this.getTile(plane, tx, ty)
    if (this.getFurnitureAt(plane, tx, ty)) return false

    if (tile === TileId.LADDER_UP) {
      return (
        plane >= 0 &&
        plane <= 2 &&
        !isSolidTile(current, false, false) &&
        current !== TileId.LADDER_UP &&
        current !== TileId.STAIRS_UP &&
        current !== TileId.STAIRS_DOWN
      )
    }

    if (
      tile === TileId.WOOD_FLOOR ||
      tile === TileId.STONE_FLOOR ||
      tile === TileId.OBSIDIAN_FLOOR ||
      tile === TileId.SCAFFOLD ||
      tile === TileId.RAILING
    ) {
      if (plane >= 1 && current === TileId.VOID) {
        // Must connect to an adjacent floor/ladder/wall/cloud tile
        return (
          this.getTile(plane, tx + 1, ty) !== TileId.VOID ||
          this.getTile(plane, tx - 1, ty) !== TileId.VOID ||
          this.getTile(plane, tx, ty + 1) !== TileId.VOID ||
          this.getTile(plane, tx, ty - 1) !== TileId.VOID
        )
      }
      if (
        (tile === TileId.STONE_FLOOR || tile === TileId.OBSIDIAN_FLOOR) &&
        current === TileId.LAVA
      ) {
        return true
      }
      return (
        current === TileId.GRASS ||
        current === TileId.DIRT ||
        current === TileId.SAND ||
        current === TileId.FLOWER ||
        current === TileId.PATH ||
        current === TileId.SWAMP ||
        current === TileId.SNOW ||
        current === TileId.FARMLAND ||
        current === TileId.CAVE_FLOOR ||
        current === TileId.WOOD_FLOOR ||
        current === TileId.CLOUD ||
        current === TileId.DUNGEON_FLOOR ||
        current === TileId.ABYSS_FLOOR
      )
    }

    if (tile === TileId.BRIDGE) {
      return current === TileId.WATER || current === TileId.DEEP_WATER || current === TileId.VOID
    }

    return !isSolidTile(current, false, false)
  }

  getFurnitureAt(plane: PlaneId, tx: number, ty: number): FurnitureEntity | undefined {
    return this.furniture.find(
      (f) => f.plane === plane && f.tx === tx && f.ty === ty,
    )
  }

  addFurniture(entity: FurnitureEntity): void {
    this.furniture.push(entity)
  }

  removeFurniture(id: string): FurnitureEntity | null {
    const idx = this.furniture.findIndex((f) => f.id === id)
    if (idx < 0) return null
    const [removed] = this.furniture.splice(idx, 1)
    return removed
  }

  isBlockedAtPixel(
    plane: PlaneId,
    px: number,
    py: number,
    radius: number,
    inBoat = false,
    lavaResist = false,
  ): boolean {
    const minTx = Math.floor((px - radius) / 16)
    const maxTx = Math.floor((px + radius) / 16)
    const minTy = Math.floor((py - radius) / 16)
    const maxTy = Math.floor((py + radius) / 16)
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = this.getTile(plane, tx, ty)
        if (isSolidTile(tile, inBoat, lavaResist)) return true
        const furn = this.getFurnitureAt(plane, tx, ty)
        if (furn && furn.type !== 'bed') return true
      }
    }
    return false
  }

  /** Export compact chunk-diff records for storage */
  exportDiffs(): TileDiff[] {
    const out: TileDiff[] = []
    for (const [chunkKey, bucket] of this.chunkDiffs) {
      const [pStr, cxStr, cyStr] = chunkKey.split(':')
      const plane = Number(pStr) as PlaneId
      const cx = Number(cxStr)
      const cy = Number(cyStr)
      for (const [localIdx, tile] of bucket) {
        const lx = localIdx % CHUNK_SIZE
        const ly = Math.floor(localIdx / CHUNK_SIZE)
        out.push({
          plane,
          tx: cx * CHUNK_SIZE + lx,
          ty: cy * CHUNK_SIZE + ly,
          tile,
        })
      }
    }
    return out
  }

  /** Makes the edits exactly these, undoing any others. */
  replaceEdits(edits: TileDiff[]): void {
    for (const { plane, tx, ty } of this.exportDiffs()) {
      this.setTile(plane, tx, ty, this.generated.planes[plane][ty * WORLD_SIZE + tx] as TileId)
    }
    this.applyDiffs(edits)
  }

  applyDiffs(diffs: TileDiff[]): void {
    for (const d of diffs) {
      if (PLANES.includes(d.plane)) {
        this.setTile(d.plane, d.tx, d.ty, d.tile)
      }
    }
  }

  /**
   * Computes darkness factor [0 = bright, 1 = pitch black] at a tile on a plane,
   * incorporating Day/Night sky brightness, placed torches/lanterns/lava, and dynamic entity lights!
   */
  computeDarknessAt(
    plane: PlaneId,
    tx: number,
    ty: number,
    dayTime01: number,
    dynamicLights: Array<{ tx: number; ty: number; radius: number }>,
  ): number {
    const meta = PLANE_META[plane]
    let baseDark = meta.baseDarkness
    if (plane >= 0) {
      // Day/Night cycle on Surface & Sky: 0.0..0.55 day, 0.55..0.68 sunset, 0.68..0.92 night, 0.92..1.0 dawn
      if (dayTime01 >= 0.58 && dayTime01 < 0.7) {
        baseDark = ((dayTime01 - 0.58) / 0.12) * 0.68
      } else if (dayTime01 >= 0.7 && dayTime01 < 0.9) {
        baseDark = 0.68
      } else if (dayTime01 >= 0.9) {
        baseDark = (1 - (dayTime01 - 0.9) / 0.1) * 0.68
      }
      if (plane >= 2) baseDark *= 0.45 // Sky islands stay brighter under starlight
    }

    if (baseDark <= 0.02) return 0

    let maxLight = 0
    for (const light of dynamicLights) {
      const dist = Math.hypot(tx - light.tx, ty - light.ty)
      if (dist < light.radius) {
        const contrib = 1 - dist / light.radius
        if (contrib > maxLight) maxLight = contrib
      }
    }

    // Check nearby static tile/furniture lights within 5 tiles
    const scanR = 5
    for (let oy = -scanR; oy <= scanR; oy++) {
      for (let ox = -scanR; ox <= scanR; ox++) {
        const r = getTileLightRadius(this.getTile(plane, tx + ox, ty + oy))
        if (r > 0) {
          const dist = Math.hypot(ox, oy)
          if (dist < r) {
            const contrib = 1 - dist / r
            if (contrib > maxLight) maxLight = contrib
          }
        }
      }
    }

    for (const f of this.furniture) {
      if (f.plane !== plane) continue
      const r = f.type === 'lantern' ? 6.5 : f.type === 'turret' ? 3.5 : f.type === 'furnace' ? 3 : 0
      if (r <= 0) continue
      const dist = Math.hypot(tx - f.tx, ty - f.ty)
      if (dist < r) {
        const contrib = 1 - dist / r
        if (contrib > maxLight) maxLight = contrib
      }
    }

    // Quantize light falloff into authentic stepped Minicraft retro rings!
    const steppedLight = Math.round(maxLight * 4) / 4
    return Math.max(0, baseDark * (1 - steppedLight))
  }
}
