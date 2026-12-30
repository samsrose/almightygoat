import {
  PLANES,
  TileId,
  WORLD_SIZE,
  type FurnitureEntity,
  type PlaneId,
} from './types'

export function hashStringSeed(input: string | number): number {
  if (typeof input === 'number') return (input >>> 0) || 1337
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0 || 1337
}

export function createRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) | 0
  n = Math.imul(n, 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const sx = x / scale
  const sy = y / scale
  const ix = Math.floor(sx)
  const iy = Math.floor(sy)
  const fx = sx - ix
  const fy = sy - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)

  const a = hash2d(ix, iy, seed)
  const b = hash2d(ix + 1, iy, seed)
  const c = hash2d(ix, iy + 1, seed)
  const d = hash2d(ix + 1, iy + 1, seed)
  return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy
}

function fbm(x: number, y: number, seed: number): number {
  return (
    smoothNoise(x, y, 22, seed) * 0.55 +
    smoothNoise(x, y, 10, seed + 17) * 0.3 +
    smoothNoise(x, y, 5, seed + 37) * 0.15
  )
}

export interface GeneratedWorldData {
  seed: number
  planes: Record<PlaneId, Uint8Array>
  starterFurniture: FurnitureEntity[]
  landmarks: {
    spawnX: number
    spawnY: number
    caveStairs: { tx: number; ty: number }
    skyStairs: { tx: number; ty: number }
    watchtowerLadder: { tx: number; ty: number }
    airWizardSpawn: { tx: number; ty: number }
    obsidianKnightSpawn: { tx: number; ty: number }
    magmaWyrmSpawn: { tx: number; ty: number }
    frostTitanSpawn: { tx: number; ty: number }
  }
}

function setTileRaw(grid: Uint8Array, tx: number, ty: number, tile: TileId): void {
  if (tx < 0 || ty < 0 || tx >= WORLD_SIZE || ty >= WORLD_SIZE) return
  grid[ty * WORLD_SIZE + tx] = tile
}

function fillRect(
  grid: Uint8Array,
  x0: number,
  y0: number,
  w: number,
  h: number,
  tile: TileId,
): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setTileRaw(grid, x, y, tile)
    }
  }
}

export function generateWorld(seedInput: string | number = 4205): GeneratedWorldData {
  const seed = hashStringSeed(seedInput)
  const rng = createRng(seed)

  const planes = {} as Record<PlaneId, Uint8Array>
  for (const p of PLANES) {
    planes[p] = new Uint8Array(WORLD_SIZE * WORLD_SIZE)
  }

  const cx = 64
  const cy = 64

  // 1. PLANE 0: SURFACE OVERWORLD
  const surf = planes[0]
  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const dx = (x - cx) / (WORLD_SIZE * 0.48)
      const dy = (y - cy) / (WORLD_SIZE * 0.48)
      const edgeDist = Math.sqrt(dx * dx + dy * dy)
      const elev = fbm(x, y, seed) - edgeDist * 0.46
      const moist = fbm(x + 99, y + 41, seed + 101)
      const northBias = (cy - y) / (WORLD_SIZE * 0.5)
      const southBias = (y - cy) / (WORLD_SIZE * 0.5)

      let tile = TileId.GRASS
      if (elev < -0.02) {
        tile = TileId.DEEP_WATER
      } else if (elev < 0.08) {
        tile = TileId.WATER
      } else if (elev < 0.14 || (southBias > 0.25 && moist < 0.56)) {
        tile = TileId.SAND
        if (hash2d(x, y, seed + 201) > 0.945 && elev > 0.16) tile = TileId.CACTUS
      } else if (northBias > 0.35 && elev > 0.26) {
        tile = TileId.SNOW
        if (hash2d(x, y, seed + 211) > 0.88) tile = TileId.TREE_PINE
      } else if (elev > 0.48) {
        tile = TileId.ROCK
      } else if (moist > 0.66 && elev < 0.28) {
        tile = TileId.SWAMP
      } else {
        tile = TileId.GRASS
        const r = hash2d(x, y, seed + 307)
        if (r > 0.86) tile = moist > 0.52 ? TileId.TREE_OAK : TileId.TREE_PINE
        else if (r < 0.05) tile = TileId.FLOWER
      }
      setTileRaw(surf, x, y, tile)
    }
  }

  // Carve lush starter island plaza at (64, 64) with guaranteed trees, rocks, sand beach, water, and a 2-story watchtower!
  for (let y = cy - 14; y <= cy + 14; y++) {
    for (let x = cx - 16; x <= cx + 16; x++) {
      const dist = Math.hypot(x - cx, y - cy)
      if (dist < 13) {
        setTileRaw(surf, x, y, TileId.GRASS)
      }
    }
  }
  // Scenic starter beach & lake right to the east of spawn (for instant boating & iconic grass/sand/water look!)
  for (let y = cy - 6; y <= cy + 8; y++) {
    for (let x = cx + 8; x <= cx + 16; x++) {
      const d = Math.hypot(x - (cx + 13), y - (cy + 1))
      if (d < 4.5) setTileRaw(surf, x, y, TileId.WATER)
      else if (d < 6.4) setTileRaw(surf, x, y, TileId.SAND)
    }
  }
  // Stone ridge on the west edge of starter base (matching minicraft-gameplay.jpg cliff fort!)
  for (let y = cy - 5; y <= cy + 4; y++) {
    for (let x = cx - 12; x <= cx - 7; x++) {
      if (y === cy && x >= cx - 9) continue
      setTileRaw(surf, x, y, TileId.ROCK)
    }
  }
  // Cozy starter wooden plaza + oak & pine trees right next to spawn
  fillRect(surf, cx - 2, cy - 2, 5, 4, TileId.WOOD_FLOOR)
  fillRect(surf, cx - 1, cy + 2, 3, 2, TileId.PATH)
  const starterTrees: [number, number, TileId][] = [
    [cx - 5, cy - 4, TileId.TREE_OAK],
    [cx - 4, cy - 5, TileId.TREE_OAK],
    [cx + 4, cy - 5, TileId.TREE_OAK],
    [cx + 5, cy - 4, TileId.TREE_PINE],
    [cx - 5, cy + 4, TileId.TREE_PINE],
    [cx + 5, cy + 4, TileId.TREE_OAK],
    [cx + 3, cy - 6, TileId.TREE_OAK],
    [cx - 3, cy + 5, TileId.FLOWER],
    [cx + 4, cy + 2, TileId.FLOWER],
    [cx + 10, cy + 5, TileId.CACTUS],
  ]
  for (const [tx, ty, t] of starterTrees) setTileRaw(surf, tx, ty, t)

  // Starter Cave entrance (near east-north edge of clearing)
  const caveStairs = { tx: cx + 5, ty: cy - 2 }
  fillRect(surf, caveStairs.tx - 1, caveStairs.ty - 1, 3, 3, TileId.STONE_FLOOR)
  setTileRaw(surf, caveStairs.tx, caveStairs.ty, TileId.STAIRS_DOWN)

  // Starter Sky Stairs (classic Minicraft: ringed with HARD_ROCK!)
  const skyStairs = { tx: cx, ty: cy - 11 }
  fillRect(surf, skyStairs.tx - 2, skyStairs.ty - 2, 5, 5, TileId.STONE_FLOOR)
  for (let y = skyStairs.ty - 1; y <= skyStairs.ty + 1; y++) {
    for (let x = skyStairs.tx - 1; x <= skyStairs.tx + 1; x++) {
      if (x === skyStairs.tx && y === skyStairs.ty) continue
      setTileRaw(surf, x, y, TileId.HARD_ROCK)
    }
  }
  setTileRaw(surf, skyStairs.tx, skyStairs.ty, TileId.STAIRS_UP)

  // Starter 2-Story Watchtower Ladder right by spawn!
  const watchtowerLadder = { tx: cx - 4, ty: cy - 1 }
  fillRect(surf, watchtowerLadder.tx - 1, watchtowerLadder.ty - 1, 3, 3, TileId.WOOD_FLOOR)
  setTileRaw(surf, watchtowerLadder.tx, watchtowerLadder.ty, TileId.LADDER_UP)

  // Frost Titan northern mountain arena on Plane 0
  const frostTitanSpawn = { tx: cx, ty: 20 }
  for (let y = frostTitanSpawn.ty - 7; y <= frostTitanSpawn.ty + 7; y++) {
    for (let x = frostTitanSpawn.tx - 7; x <= frostTitanSpawn.tx + 7; x++) {
      const d = Math.hypot(x - frostTitanSpawn.tx, y - frostTitanSpawn.ty)
      if (d < 6.5) setTileRaw(surf, x, y, TileId.SNOW)
      else if (d < 8) setTileRaw(surf, x, y, TileId.ROCK)
    }
  }

  // 2. PLANE +1: ELEVATED UPPER DECK / CLIFF TOPS / 2ND-FLOOR FORTS
  const upper1 = planes[1]
  // Starts as VOID everywhere except natural high cliff plateaus & starter watchtower 2nd floor!
  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      if (surf[y * WORLD_SIZE + x] === TileId.ROCK) {
        // High stone plateaus can be built upon or climbed to!
        const n = hash2d(x, y, seed + 511)
        if (n > 0.65) setTileRaw(upper1, x, y, TileId.STONE_FLOOR)
      }
    }
  }
  // Starter Watchtower 2nd Floor directly above watchtowerLadder with railings!
  fillRect(upper1, watchtowerLadder.tx - 2, watchtowerLadder.ty - 2, 5, 5, TileId.WOOD_FLOOR)
  for (let x = watchtowerLadder.tx - 2; x <= watchtowerLadder.tx + 2; x++) {
    setTileRaw(upper1, x, watchtowerLadder.ty - 2, TileId.RAILING)
    setTileRaw(upper1, x, watchtowerLadder.ty + 2, TileId.RAILING)
  }
  for (let y = watchtowerLadder.ty - 2; y <= watchtowerLadder.ty + 2; y++) {
    setTileRaw(upper1, watchtowerLadder.tx - 2, y, TileId.RAILING)
    setTileRaw(upper1, watchtowerLadder.tx + 2, y, TileId.RAILING)
  }
  setTileRaw(upper1, watchtowerLadder.tx, watchtowerLadder.ty, TileId.LADDER_DOWN)

  // 3. PLANE +2: SKY ISLANDS & ARCH MAGE ARENA
  const sky2 = planes[2]
  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const n = fbm(x + 33, y + 77, seed + 701)
      const dist = Math.hypot(x - cx, y - cy)
      if (n > 0.56 && dist < 52) {
        setTileRaw(sky2, x, y, n > 0.69 ? TileId.CLOUD_WALL : TileId.CLOUD)
      }
    }
  }
  // Main Sky Island plaza matching skyStairs & Arch Mage arena
  const airWizardSpawn = { tx: cx, ty: cy - 2 }
  for (let y = cy - 16; y <= cy + 8; y++) {
    for (let x = cx - 14; x <= cx + 14; x++) {
      const d = Math.hypot(x - cx, y - (cy - 4))
      if (d < 13) setTileRaw(sky2, x, y, TileId.CLOUD)
    }
  }
  setTileRaw(sky2, skyStairs.tx, skyStairs.ty, TileId.STAIRS_DOWN)
  // Stairs up to Upper Sky Citadel (+3)
  setTileRaw(sky2, cx + 8, cy - 4, TileId.STAIRS_UP)

  // 4. PLANE +3: UPPER SKY CITADEL (Thunder Crystals & Storm Sovereign)
  const sky3 = planes[3]
  for (let y = cy - 14; y <= cy + 10; y++) {
    for (let x = cx - 14; x <= cx + 14; x++) {
      const d = Math.hypot(x - (cx + 2), y - (cy - 2))
      if (d < 12) {
        const r = hash2d(x, y, seed + 909)
        setTileRaw(
          sky3,
          x,
          y,
          r > 0.91 && d > 4 ? TileId.THUNDER_CRYSTAL : TileId.CLOUD,
        )
      }
    }
  }
  setTileRaw(sky3, cx + 8, cy - 4, TileId.STAIRS_DOWN)

  // 5. UNDERGROUND PLANES -1, -2, -3 (Iron Caves, Gold/Lapis Caverns, Gem/Lava Depths)
  const generateCavePlane = (
    plane: -1 | -2 | -3,
    upStairs: { tx: number; ty: number },
    downStairs: { tx: number; ty: number },
  ) => {
    const grid = planes[plane]
    const offset = Math.abs(plane) * 197
    for (let y = 0; y < WORLD_SIZE; y++) {
      for (let x = 0; x < WORLD_SIZE; x++) {
        if (x < 2 || y < 2 || x >= WORLD_SIZE - 2 || y >= WORLD_SIZE - 2) {
          setTileRaw(grid, x, y, TileId.HARD_ROCK)
          continue
        }
        const n = fbm(x, y, seed + offset)
        const oreRoll = hash2d(x, y, seed + offset + 55)
        if (n < 0.44) {
          if (plane === -3 && n < 0.25) setTileRaw(grid, x, y, TileId.LAVA)
          else if (plane === -1 && n < 0.23) setTileRaw(grid, x, y, TileId.WATER)
          else setTileRaw(grid, x, y, TileId.CAVE_FLOOR)
        } else {
          let tile = TileId.ROCK
          if (plane === -1) {
            if (oreRoll > 0.9) tile = TileId.IRON_ORE
            else if (oreRoll > 0.81) tile = TileId.COAL_ORE
          } else if (plane === -2) {
            if (oreRoll > 0.91) tile = TileId.GOLD_ORE
            else if (oreRoll > 0.84) tile = TileId.LAPIS_ORE
            else if (oreRoll > 0.77) tile = TileId.IRON_ORE
          } else {
            if (oreRoll > 0.92) tile = TileId.GEM_ORE
            else if (oreRoll > 0.85) tile = TileId.GOLD_ORE
            else if (oreRoll > 0.78) tile = TileId.COAL_ORE
          }
          setTileRaw(grid, x, y, tile)
        }
      }
    }
    // Clear roomy corridors around stairs & rich starter ore veins right nearby!
    const clearRoom = (rx: number, ry: number, rad: number) => {
      for (let y = ry - rad; y <= ry + rad; y++) {
        for (let x = rx - rad; x <= rx + rad; x++) {
          if (Math.hypot(x - rx, y - ry) <= rad) {
            setTileRaw(grid, x, y, TileId.CAVE_FLOOR)
          }
        }
      }
    }
    clearRoom(upStairs.tx, upStairs.ty, 5)
    clearRoom(downStairs.tx, downStairs.ty, 5)
    // Carve direct winding path between upStairs and downStairs so players/bots never get trapped!
    let px = upStairs.tx
    let py = upStairs.ty
    while (px !== downStairs.tx || py !== downStairs.ty) {
      fillRect(grid, px - 1, py - 1, 3, 3, TileId.CAVE_FLOOR)
      if (px < downStairs.tx) px++
      else if (px > downStairs.tx) px--
      else if (py < downStairs.ty) py++
      else if (py > downStairs.ty) py--
    }
    // Seed guaranteed visible ore nodes on the cave walls near arrival!
    const signatureOre =
      plane === -1
        ? TileId.IRON_ORE
        : plane === -2
          ? TileId.GOLD_ORE
          : TileId.GEM_ORE
    const secondaryOre =
      plane === -1
        ? TileId.COAL_ORE
        : plane === -2
          ? TileId.LAPIS_ORE
          : TileId.GOLD_ORE
    setTileRaw(grid, upStairs.tx - 4, upStairs.ty - 1, signatureOre)
    setTileRaw(grid, upStairs.tx - 4, upStairs.ty, signatureOre)
    setTileRaw(grid, upStairs.tx - 4, upStairs.ty + 1, secondaryOre)
    setTileRaw(grid, upStairs.tx + 4, upStairs.ty, signatureOre)
    setTileRaw(grid, upStairs.tx, upStairs.ty - 4, secondaryOre)

    setTileRaw(grid, upStairs.tx, upStairs.ty, TileId.STAIRS_UP)
    setTileRaw(grid, downStairs.tx, downStairs.ty, TileId.STAIRS_DOWN)
  }

  const stairs12 = { tx: cx - 4, ty: cy + 8 }
  const stairs23 = { tx: cx + 10, ty: cy + 6 }
  const stairs34 = { tx: cx, ty: cy + 12 }
  generateCavePlane(-1, caveStairs, stairs12)
  generateCavePlane(-2, stairs12, stairs23)
  generateCavePlane(-3, stairs23, stairs34)

  // 6. PLANE -4: THE OBSIDIAN DUNGEON (Obsidian Knight Boss!)
  const dung = planes[-4]
  fillRect(dung, 0, 0, WORLD_SIZE, WORLD_SIZE, TileId.DUNGEON_WALL)
  // Grand dungeon hall + treasure wings
  fillRect(dung, cx - 16, cy - 12, 33, 30, TileId.DUNGEON_FLOOR)
  // Pillars and obsidian ore veins
  for (const [px, py] of [
    [cx - 8, cy - 4],
    [cx + 8, cy - 4],
    [cx - 8, cy + 6],
    [cx + 8, cy + 6],
  ]) {
    fillRect(dung, px, py, 2, 2, TileId.DUNGEON_WALL)
  }
  for (let i = -10; i <= 10; i += 4) {
    setTileRaw(dung, cx + i, cy - 12, TileId.OBSIDIAN_ORE)
    setTileRaw(dung, cx + i, cy + 17, TileId.OBSIDIAN_ORE)
  }
  setTileRaw(dung, stairs34.tx, stairs34.ty, TileId.STAIRS_UP)
  const stairs45 = { tx: cx, ty: cy - 9 }
  setTileRaw(dung, stairs45.tx, stairs45.ty, TileId.STAIRS_DOWN)
  const obsidianKnightSpawn = { tx: cx, ty: cy }

  // 7. PLANE -5: ABYSSAL CORE (Mythril, Goatsteel & Dire Great Wolf!)
  const abyss = planes[-5]
  fillRect(abyss, 0, 0, WORLD_SIZE, WORLD_SIZE, TileId.HARD_ROCK)
  for (let y = cy - 18; y <= cy + 18; y++) {
    for (let x = cx - 18; x <= cx + 18; x++) {
      const d = Math.hypot(x - cx, y - cy)
      if (d < 16) {
        const ring = Math.abs(d - 9)
        if (ring < 1.8 && Math.abs(x - cx) > 3 && Math.abs(y - cy) > 3) {
          setTileRaw(abyss, x, y, TileId.LAVA)
        } else {
          setTileRaw(abyss, x, y, TileId.ABYSS_FLOOR)
        }
      } else if (d < 18) {
        const r = rng()
        setTileRaw(
          abyss,
          x,
          y,
          r > 0.72
            ? TileId.STARSTEEL_ORE
            : r > 0.45
              ? TileId.MYTHRIL_ORE
              : TileId.HARD_ROCK,
        )
      }
    }
  }
  setTileRaw(abyss, stairs45.tx, stairs45.ty, TileId.STAIRS_UP)
  const magmaWyrmSpawn = { tx: cx, ty: cy + 3 }

  // Starter furniture right in the village plaza + upper deck + dungeon vault!
  const starterFurniture: FurnitureEntity[] = [
    {
      id: 'furn_starter_wb',
      type: 'workbench',
      plane: 0,
      tx: cx + 2,
      ty: cy - 2,
      hp: 40,
      maxHp: 40,
    },
    {
      id: 'furn_starter_chest',
      type: 'chest',
      plane: 0,
      tx: cx - 2,
      ty: cy - 2,
      hp: 40,
      maxHp: 40,
      chestItems: [
        { id: 'wood', count: 8 },
        { id: 'apple', count: 4 },
        { id: 'torch', count: 4 },
        { id: 'arrow', count: 16 },
      ],
    },
    {
      id: 'furn_starter_lantern',
      type: 'lantern',
      plane: 0,
      tx: cx + 2,
      ty: cy + 1,
      hp: 30,
      maxHp: 30,
    },
    {
      id: 'furn_tower_lantern',
      type: 'lantern',
      plane: 1,
      tx: watchtowerLadder.tx + 1,
      ty: watchtowerLadder.ty - 1,
      hp: 30,
      maxHp: 30,
    },
    {
      id: 'furn_dungeon_chest',
      type: 'chest',
      plane: -4,
      tx: cx - 12,
      ty: cy,
      hp: 50,
      maxHp: 50,
      chestItems: [
        { id: 'gem', count: 4 },
        { id: 'obsidian_shard', count: 6 },
        { id: 'potion_health', count: 3 },
      ],
    },
  ]

  return {
    seed,
    planes,
    starterFurniture,
    landmarks: {
      spawnX: cx * 16 + 8,
      spawnY: cy * 16 + 8,
      caveStairs,
      skyStairs,
      watchtowerLadder,
      airWizardSpawn,
      obsidianKnightSpawn,
      magmaWyrmSpawn,
      frostTitanSpawn,
    },
  }
}

/**
 * Hand-crafted peaceful Tutorial Island campaign map:
 * Zero bots, zero hostile ambushes, clear sunlit resource zones (Oak Grove, Craft Courtyard,
 * Stone Quarry, lit Iron & Coal Mine, and Build Lawn) so new players master every Minecraft/Minicraft
 * resource loop calmly before entering the procedural Open World.
 */
export function generateTutorialWorld(): GeneratedWorldData {
  const seed = hashStringSeed('tutorial-island-v1')
  const planes = {} as Record<PlaneId, Uint8Array>
  for (const p of PLANES) {
    planes[p] = new Uint8Array(WORLD_SIZE * WORLD_SIZE)
  }

  const cx = 64
  const cy = 64
  const surf = planes[0]

  // 1. Ocean surrounding a lush sunlit Tutorial Island
  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const dx = (x - cx) / 17
      const dy = (y - cy) / 14
      const n = (smoothNoise(x, y, 8, seed) - 0.5) * 0.22
      const d = Math.hypot(dx, dy) + n
      if (d < 0.82) {
        setTileRaw(surf, x, y, TileId.GRASS)
      } else if (d < 0.98) {
        setTileRaw(surf, x, y, TileId.SAND)
      } else if (d < 1.18) {
        setTileRaw(surf, x, y, TileId.WATER)
      } else {
        setTileRaw(surf, x, y, TileId.DEEP_WATER)
      }
    }
  }

  // Tidy dirt/gravel walkways connecting all 4 learning zones from spawn (64, 64)
  fillRect(surf, cx - 1, cy - 1, 3, 3, TileId.PATH)
  fillRect(surf, cx + 2, cy, 4, 1, TileId.PATH) // East -> Craft Courtyard
  fillRect(surf, cx - 5, cy, 4, 1, TileId.PATH) // West -> Build Lawn
  fillRect(surf, cx, cy + 2, 1, 4, TileId.PATH) // South -> Quarry / Mine junction
  fillRect(surf, cx - 3, cy + 5, 3, 1, TileId.PATH) // -> Stone Quarry
  fillRect(surf, cx + 1, cy + 5, 4, 1, TileId.PATH) // -> Cave Entrance

  // Zone A (North-West): Oak Grove for Wood gathering (nearest oak sits clearly left of the top tutorial card!)
  const oakTrees: [number, number, TileId][] = [
    [cx - 3, cy - 2, TileId.TREE_OAK],
    [cx - 5, cy - 2, TileId.TREE_OAK],
    [cx - 4, cy - 4, TileId.TREE_OAK],
    [cx - 2, cy - 5, TileId.TREE_OAK],
    [cx + 2, cy - 5, TileId.TREE_OAK],
    [cx + 4, cy - 4, TileId.TREE_PINE],
    [cx - 7, cy - 4, TileId.TREE_PINE],
    [cx + 6, cy - 5, TileId.TREE_OAK],
    [cx - 3, cy + 3, TileId.FLOWER],
    [cx + 3, cy - 2, TileId.FLOWER],
    [cx + 2, cy + 3, TileId.FLOWER],
  ]
  for (const [tx, ty, t] of oakTrees) setTileRaw(surf, tx, ty, t)

  // Zone B (East): Craft Courtyard with Workbench, Furnace, and Chest
  fillRect(surf, cx + 5, cy - 2, 5, 5, TileId.WOOD_FLOOR)

  // Zone C (South-West): Exposed Stone Quarry boulders (mineable with Wood Pickaxe!)
  for (const [rx, ry] of [
    [cx - 6, cy + 4],
    [cx - 5, cy + 4],
    [cx - 6, cy + 5],
    [cx - 5, cy + 5],
    [cx - 4, cy + 6],
    [cx - 5, cy + 6],
    [cx - 6, cy + 6],
    [cx - 3, cy + 6],
  ]) {
    setTileRaw(surf, rx, ry, TileId.ROCK)
  }

  // Zone D (South-East): Shallow Iron & Coal Mine entrance
  const caveStairs = { tx: cx + 6, ty: cy + 5 }
  fillRect(surf, caveStairs.tx - 1, caveStairs.ty - 1, 3, 3, TileId.STONE_FLOOR)
  setTileRaw(surf, caveStairs.tx, caveStairs.ty, TileId.STAIRS_DOWN)

  // Tutorial Cave -1: Bright, torch-lit shallow cavern with rich visible Coal & Iron Ore right beside the stairs!
  const cave1 = planes[-1]
  fillRect(cave1, 0, 0, WORLD_SIZE, WORLD_SIZE, TileId.HARD_ROCK)
  for (let y = caveStairs.ty - 6; y <= caveStairs.ty + 6; y++) {
    for (let x = caveStairs.tx - 6; x <= caveStairs.tx + 6; x++) {
      const d = Math.hypot(x - caveStairs.tx, y - caveStairs.ty)
      if (d <= 4.3) setTileRaw(cave1, x, y, TileId.CAVE_FLOOR)
      else if (d <= 6.2) setTileRaw(cave1, x, y, TileId.ROCK)
    }
  }
  // Exposed Coal & Iron veins 3 steps from stairs
  setTileRaw(cave1, caveStairs.tx - 3, caveStairs.ty - 1, TileId.COAL_ORE)
  setTileRaw(cave1, caveStairs.tx - 3, caveStairs.ty, TileId.COAL_ORE)
  setTileRaw(cave1, caveStairs.tx - 3, caveStairs.ty + 1, TileId.IRON_ORE)
  setTileRaw(cave1, caveStairs.tx + 3, caveStairs.ty - 1, TileId.IRON_ORE)
  setTileRaw(cave1, caveStairs.tx + 3, caveStairs.ty, TileId.IRON_ORE)
  setTileRaw(cave1, caveStairs.tx + 3, caveStairs.ty + 1, TileId.COAL_ORE)
  setTileRaw(cave1, caveStairs.tx, caveStairs.ty - 3, TileId.IRON_ORE)
  setTileRaw(cave1, caveStairs.tx, caveStairs.ty + 3, TileId.COAL_ORE)
  // Warm cave torches so the tutorial mine is welcoming and clearly visible
  setTileRaw(cave1, caveStairs.tx - 2, caveStairs.ty - 2, TileId.TORCH_TILE)
  setTileRaw(cave1, caveStairs.tx + 2, caveStairs.ty - 2, TileId.TORCH_TILE)
  setTileRaw(cave1, caveStairs.tx - 2, caveStairs.ty + 2, TileId.TORCH_TILE)
  setTileRaw(cave1, caveStairs.tx + 2, caveStairs.ty + 2, TileId.TORCH_TILE)
  setTileRaw(cave1, caveStairs.tx, caveStairs.ty, TileId.STAIRS_UP)

  const starterFurniture: FurnitureEntity[] = [
    {
      id: 'tut_workbench',
      type: 'workbench',
      plane: 0,
      tx: cx + 6,
      ty: cy - 1,
      hp: 40,
      maxHp: 40,
    },
    {
      id: 'tut_furnace',
      type: 'furnace',
      plane: 0,
      tx: cx + 8,
      ty: cy - 1,
      hp: 40,
      maxHp: 40,
    },
    {
      id: 'tut_chest',
      type: 'chest',
      plane: 0,
      tx: cx + 6,
      ty: cy + 1,
      hp: 40,
      maxHp: 40,
      chestItems: [
        { id: 'apple', count: 4 },
        { id: 'torch', count: 6 },
      ],
    },
    {
      id: 'tut_lantern',
      type: 'lantern',
      plane: 0,
      tx: cx + 8,
      ty: cy + 1,
      hp: 30,
      maxHp: 30,
    },
  ]

  // Off-island placeholder landmarks so types stay clean (unused during tutorial)
  const skyStairs = { tx: 4, ty: 4 }
  const watchtowerLadder = { tx: cx - 5, ty: cy }
  return {
    seed,
    planes,
    starterFurniture,
    landmarks: {
      spawnX: cx * 16 + 8,
      spawnY: cy * 16 + 8,
      caveStairs,
      skyStairs,
      watchtowerLadder,
      airWizardSpawn: { tx: 64, ty: 64 },
      obsidianKnightSpawn: { tx: 64, ty: 64 },
      magmaWyrmSpawn: { tx: 64, ty: 64 },
      frostTitanSpawn: { tx: 64, ty: 20 },
    },
  }
}
