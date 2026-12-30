// Procedural 16x16 pixel-art sprite atlas for Minicraft+ Skyward.
// Every tile, auto-border, furniture station, animated hero/mob, multi-tile boss,
// HUD heart/stamina bolt/backpack, and item icon is drawn pixel-perfectly on offscreen canvases.

import { PALETTE } from './palette'
import { TileId, type BossKind, type Direction, type FurnitureType, type MobKind } from '../game/types'

export type SpriteCanvas = HTMLCanvasElement

function makeCanvas(w = 16, h = 16): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = false
  return { canvas, ctx }
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function drawPixelGrid(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  colors: Record<string, string>,
  ox = 0,
  oy = 0,
) {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]
      const col = colors[ch]
      if (col) {
        ctx.fillStyle = col
        ctx.fillRect(ox + x, oy + y, 1, 1)
      }
    }
  }
}

export interface SpriteAtlas {
  tiles: Partial<Record<TileId, SpriteCanvas>>
  tileVariants: Partial<Record<TileId, SpriteCanvas[]>>
  furniture: Partial<Record<FurnitureType, SpriteCanvas>>
  mobs: Record<string, SpriteCanvas>
  bosses: Partial<Record<BossKind, SpriteCanvas>>
  items: Record<string, SpriteCanvas>
  hud: {
    heartFull: SpriteCanvas
    heartHalf: SpriteCanvas
    heartEmpty: SpriteCanvas
    staminaFull: SpriteCanvas
    staminaEmpty: SpriteCanvas
    hungerFull: SpriteCanvas
    hungerEmpty: SpriteCanvas
    bubbleFull: SpriteCanvas
    armorFull: SpriteCanvas
    backpack: SpriteCanvas
    boat: SpriteCanvas
  }
  getTileVariant(tile: TileId, tx: number, ty: number): SpriteCanvas | undefined
  getHeroSprite(
    tunic: string,
    hair: string,
    dir: Direction,
    frame: number,
    armorColor: string | null,
  ): SpriteCanvas
}

let cachedAtlas: SpriteAtlas | null = null

function createTileSprite(tile: TileId, variant = 0): SpriteCanvas | null {
  const c = makeCanvas(16, 16)
  if (!c) return null
  const { canvas, ctx } = c
  const P = PALETTE
  const v = variant & 3

  switch (tile) {
    case TileId.GRASS: {
      // Rich lush Minicraft+ grass with 4 organic variants (clover tufts, varied sunlit blades, subtle depth)
      px(ctx, 0, 0, 16, 16, P.grassBase)
      // Subtle organic ground patches so fields never look flat
      if (v === 0) {
        px(ctx, 1, 2, 3, 2, '#4b964c')
        px(ctx, 10, 9, 4, 2, '#4b964c')
        px(ctx, 3, 4, 1, 1, P.grassTuft)
        px(ctx, 4, 3, 1, 2, P.grassLight)
        px(ctx, 11, 3, 1, 1, P.grassTuft)
        px(ctx, 7, 10, 1, 1, P.grassTuft)
        px(ctx, 8, 9, 1, 2, P.grassLight)
        px(ctx, 13, 13, 1, 1, P.grassDark)
        px(ctx, 2, 13, 2, 1, P.grassDark)
      } else if (v === 1) {
        px(ctx, 6, 1, 4, 2, '#57a857')
        px(ctx, 2, 10, 3, 2, '#4a934a')
        px(ctx, 2, 5, 1, 2, P.grassLight)
        px(ctx, 3, 6, 1, 1, P.grassTuft)
        px(ctx, 12, 4, 1, 1, P.grassTuft)
        px(ctx, 13, 3, 1, 2, P.grassLight)
        px(ctx, 9, 12, 1, 2, P.grassDark)
        px(ctx, 10, 13, 1, 1, P.grassLight)
      } else if (v === 2) {
        px(ctx, 9, 2, 4, 3, '#4c984c')
        px(ctx, 1, 7, 3, 2, '#58a856')
        px(ctx, 5, 3, 1, 1, P.grassTuft)
        px(ctx, 13, 8, 1, 1, P.grassTuft)
        px(ctx, 4, 12, 1, 2, P.grassLight)
        px(ctx, 5, 13, 1, 1, P.grassDark)
        px(ctx, 11, 14, 2, 1, P.grassDark)
        // Tiny warm wildflower speck on 1 in 4 tiles
        px(ctx, 8, 6, 1, 1, '#a9e288')
      } else {
        px(ctx, 2, 4, 3, 2, '#56a656')
        px(ctx, 10, 11, 3, 2, '#4a944a')
        px(ctx, 1, 2, 1, 1, P.grassLight)
        px(ctx, 10, 3, 1, 2, P.grassLight)
        px(ctx, 11, 4, 1, 1, P.grassDark)
        px(ctx, 6, 8, 1, 1, P.grassTuft)
        px(ctx, 3, 14, 1, 1, P.grassTuft)
        px(ctx, 14, 12, 1, 1, P.grassLight)
      }
      break
    }
    case TileId.SAND: {
      // Authentic Minicraft desert sand matching minicraft-plus-banner.png (warm yellow + pale rings + grain!)
      px(ctx, 0, 0, 16, 16, P.sandBase)
      const grains: [number, number][][] = [
        [[2, 3], [11, 2], [6, 9], [13, 12], [4, 14]],
        [[4, 2], [13, 6], [2, 11], [9, 13], [12, 3]],
        [[1, 6], [8, 3], [12, 10], [5, 13], [14, 14]],
        [[3, 4], [10, 7], [7, 12], [14, 2], [2, 13]],
      ]
      for (const [gx, gy] of grains[v]) {
        px(ctx, gx, gy, 1, 1, P.sandDark)
      }
      // Signature Minicraft pale sand-ring dimple on 2 of 4 variants (just like banner!)
      if (v === 1 || v === 3) {
        const rx = v === 1 ? 5 : 9
        const ry = v === 1 ? 5 : 8
        px(ctx, rx, ry - 1, 2, 1, P.sandLight)
        px(ctx, rx - 1, ry, 1, 2, P.sandLight)
        px(ctx, rx + 2, ry, 1, 2, '#d5c95e')
        px(ctx, rx, ry + 2, 2, 1, '#d5c95e')
      } else {
        px(ctx, 9, 4, 2, 1, P.sandLight)
        px(ctx, 3, 11, 2, 1, P.sandLight)
      }
      break
    }
    case TileId.WATER: {
      // Seamless rich cobalt-azure Minecraft water (zero checkerboard grid tiles!)
      px(ctx, 0, 0, 16, 16, '#3f87e8')
      const ox = v * 4
      px(ctx, (1 + ox) % 12, 3, 4, 1, '#5ca3f7')
      px(ctx, (2 + ox) % 12, 4, 2, 1, '#8cc4ff')
      px(ctx, (7 + ox) % 11, 10, 5, 1, '#5ca3f7')
      px(ctx, (9 + ox) % 11, 11, 2, 1, '#8cc4ff')
      px(ctx, (3 + ox) % 12, 14, 3, 1, '#3274d1')
      break
    }
    case TileId.DEEP_WATER: {
      px(ctx, 0, 0, 16, 16, '#265ec2')
      const ox = v * 4
      px(ctx, (2 + ox) % 12, 5, 4, 1, '#3974d8')
      px(ctx, (8 + ox) % 11, 11, 4, 1, '#3974d8')
      px(ctx, (4 + ox) % 12, 14, 3, 1, '#1d4ea6')
      break
    }
    case TileId.DIRT: {
      // Rich Minecraft-style speckled coarse soil with warm clods & subtle gravel pebbles
      px(ctx, 0, 0, 16, 16, '#875e3c')
      const darkSpots: [number, number, number, number][] = [
        [(1 + v * 3) % 13, 1, 3, 2],
        [(8 + v * 2) % 13, 4, 3, 2],
        [(3 + v * 4) % 13, 9, 3, 2],
        [(10 + v * 3) % 13, 12, 3, 2],
      ]
      for (const [dx, dy, dw, dh] of darkSpots) px(ctx, dx, dy, dw, dh, '#6f4b2e')
      px(ctx, (5 + v * 2) % 14, 2, 2, 1, '#9e734d')
      px(ctx, (12 + v * 3) % 14, 7, 2, 2, '#9e734d')
      px(ctx, (2 + v * 5) % 14, 13, 2, 1, '#9e734d')
      // Tiny realistic gravel specks
      px(ctx, (6 + v * 3) % 14, 6, 1, 1, '#7a7570')
      px(ctx, (11 + v) % 14, 10, 1, 1, '#5c3c22')
      px(ctx, (4 + v * 2) % 14, 14, 1, 1, '#7a7570')
      break
    }
    case TileId.FARMLAND: {
      px(ctx, 0, 0, 16, 16, P.dirtDark)
      for (let y = 1; y < 16; y += 3) {
        px(ctx, 1, y, 14, 2, P.dirtBase)
        px(ctx, 1, y, 14, 1, '#6f4a2e')
      }
      break
    }
    case TileId.WHEAT_1:
    case TileId.WHEAT_2:
    case TileId.WHEAT_3: {
      px(ctx, 0, 0, 16, 16, P.dirtDark)
      for (let y = 1; y < 16; y += 3) px(ctx, 1, y, 14, 2, P.dirtBase)
      const h = tile === TileId.WHEAT_1 ? 4 : tile === TileId.WHEAT_2 ? 7 : 10
      const col =
        tile === TileId.WHEAT_1
          ? '#6cc452'
          : tile === TileId.WHEAT_2
            ? '#b6c949'
            : '#f5cc42'
      const tip = tile === TileId.WHEAT_3 ? '#fff09c' : '#8ae068'
      for (const sx of [3, 7, 11]) {
        px(ctx, sx, 14 - h, 2, h, P.outline)
        px(ctx, sx, 14 - h, 1, h - 1, col)
        px(ctx, sx, 14 - h, 1, 2, tip)
      }
      break
    }
    case TileId.PATH: {
      px(ctx, 0, 0, 16, 16, P.pathBase)
      px(ctx, 2, 3, 3, 2, P.pathDark)
      px(ctx, 10, 2, 2, 2, '#cbb88d')
      px(ctx, 6, 10, 4, 2, P.pathDark)
      px(ctx, 12, 12, 2, 2, '#cbb88d')
      break
    }
    case TileId.SWAMP: {
      px(ctx, 0, 0, 16, 16, P.swampBase)
      px(ctx, 3, 4, 5, 3, P.swampPool)
      px(ctx, 9, 10, 4, 3, P.swampPool)
      px(ctx, 2, 11, 2, 1, '#6c9159')
      break
    }
    case TileId.SNOW: {
      px(ctx, 0, 0, 16, 16, P.snowBase)
      px(ctx, 3, 4, 2, 1, P.snowShadow)
      px(ctx, 10, 9, 3, 1, P.snowShadow)
      px(ctx, 6, 13, 2, 1, '#ffffff')
      break
    }
    case TileId.CLOUD: {
      px(ctx, 0, 0, 16, 16, P.cloudTop)
      px(ctx, 1, 12, 14, 3, P.cloudMid)
      px(ctx, 2, 14, 12, 2, P.cloudShadow)
      px(ctx, 3, 3, 4, 2, '#ffffff')
      px(ctx, 10, 6, 3, 2, '#ffffff')
      break
    }
    case TileId.CLOUD_WALL: {
      px(ctx, 0, 0, 16, 16, P.cloudShadow)
      px(ctx, 1, 1, 14, 10, P.cloudTop)
      px(ctx, 2, 2, 12, 3, '#ffffff')
      px(ctx, 1, 11, 14, 4, P.cloudMid)
      px(ctx, 0, 15, 16, 1, P.outline)
      break
    }
    case TileId.THUNDER_CRYSTAL: {
      px(ctx, 0, 0, 16, 16, P.cloudTop)
      px(ctx, 1, 13, 14, 3, P.cloudMid)
      drawPixelGrid(
        ctx,
        [
          '.......OO.......',
          '......OCCO......',
          '.....OCWWCO.....',
          '....OCWWWWCO....',
          '...OCWWCCWWCO...',
          '...OCCWWWWCCO...',
          '....OCWWWWCO....',
          '....OCCWWCCO....',
          '.....OCCCCO.....',
          '......OOOO......',
        ],
        { O: P.outline, C: P.thunderCyan, W: P.thunderCore },
        0,
        2,
      )
      break
    }
    case TileId.ROCK: {
      // Rich textured Minicraft plateau rock matching minicraft-gameplay.jpg (4 stone variants!)
      px(ctx, 0, 0, 16, 16, P.rockTop)
      px(ctx, (1 + v * 4) % 12, 2, 4, 2, '#cfd4db')
      px(ctx, (8 + v * 3) % 12, 9, 4, 3, '#b8bec7')
      px(ctx, (2 + v * 3) % 13, 4, 2, 1, P.rockSpeck)
      px(ctx, (10 + v * 2) % 14, 3, 1, 1, P.rockSpeck)
      px(ctx, (5 + v * 4) % 13, 8, 2, 2, P.rockSpeck)
      px(ctx, (11 + v) % 13, 12, 2, 1, '#7c828c')
      px(ctx, (3 + v * 2) % 14, 12, 1, 1, P.rockWhite)
      px(ctx, (8 + v * 3) % 13, 2, 2, 1, P.rockWhite)
      break
    }
    case TileId.HARD_ROCK: {
      px(ctx, 0, 0, 16, 16, P.hardRockTop)
      px(ctx, 0, 0, 16, 1, '#8d92a0')
      px(ctx, 2, 3, 4, 2, '#7b808e')
      px(ctx, 2, 5, 3, 2, P.hardRockDark)
      px(ctx, 10, 7, 3, 2, P.hardRockDark)
      px(ctx, 5, 11, 4, 2, P.hardRockDark)
      px(ctx, 0, 14, 16, 2, P.outline)
      break
    }
    case TileId.TREE_OAK: {
      // Lush layered Minicraft Oak matching minicraft-plus-banner.png with sunlit leaves + ground shadow!
      px(ctx, 0, 0, 16, 16, P.grassBase)
      px(ctx, 2, 13, 12, 3, '#3b7f3c')
      px(ctx, 1, 2, 1, 1, P.grassLight)
      px(ctx, 14, 13, 1, 1, P.grassTuft)
      drawPixelGrid(
        ctx,
        [
          '....OOOOOOOO....',
          '..OOGGGGGGGGOO..',
          '.OGGLLLGGGGGGGO.',
          '.OGLLHLLGGGGGGO.',
          'OGGLLLGGGGGGGDGO',
          'OGGGGGGGGGGGDDGO',
          'OGGGGLGGGGGGDDGO',
          'OGGDGGGGGGGGDDGO',
          '.OGDDGGGGGGDDGO.',
          '..OODDDDDDDDOO..',
          '...OOOBBBBOOO...',
          '.....OBbbBO.....',
          '.....OBbbBO.....',
          '....OOBdbBOO....',
          '....OOOOOOOO....',
        ],
        {
          O: P.outline,
          G: '#3d943f',
          L: '#6bc75d',
          H: '#97e381',
          D: '#246329',
          B: '#6b4526',
          b: '#9a6b3e',
          d: '#4f3119',
        },
        0,
        0,
      )
      break
    }
    case TileId.TREE_PINE: {
      // Rich 3-tier Minicraft Pine matching minicraft-gameplay.jpg!
      px(ctx, 0, 0, 16, 16, P.grassBase)
      px(ctx, 3, 13, 10, 3, '#3b7f3c')
      drawPixelGrid(
        ctx,
        [
          '.......OO.......',
          '......OGGO......',
          '.....OGLHGO.....',
          '....OGGLLGGO....',
          '...OOGDDDDGOO...',
          '....OGGLGGGO....',
          '...OGGLLGGGGO...',
          '..OOGGDDDDGGOO..',
          '...OGGLGGGGGO...',
          '..OGGLLGGGGDGO..',
          '.OGGGGDDDDDDGGO.',
          '.OOOOOOBBOOOOOO.',
          '......OBbO......',
          '.....OOBbOO.....',
          '.....OOOOOO.....',
        ],
        {
          O: P.outline,
          G: '#2d7d38',
          L: '#56b559',
          H: '#86d97e',
          D: '#1c5226',
          B: '#6b4526',
          b: '#94653a',
        },
        0,
        1,
      )
      break
    }
    case TileId.CACTUS: {
      px(ctx, 0, 0, 16, 16, P.sandBase)
      drawPixelGrid(
        ctx,
        [
          '......OOOO......',
          '....OOGGGGOO....',
          '...OGGLGOGGGO...',
          '..OOGGOGGGGOOO..',
          '...OGGGGGDGGO...',
          '...OGGLGGDGGO...',
          '..OOGGOGGDGOOO..',
          '...OGGGGGDGGO...',
          '...OGGOGGDGGO...',
          '..OOGGGGGDGOOO..',
          '...OGGLGGDGGO...',
          '....OOGGDGOO....',
          '.....OOOOOO.....',
        ],
        {
          O: P.outline,
          G: '#389e3c',
          L: '#6ed466',
          D: '#216b25',
        },
        0,
        2,
      )
      break
    }
    case TileId.FLOWER: {
      px(ctx, 0, 0, 16, 16, P.grassBase)
      drawPixelGrid(
        ctx,
        [
          '..OO..',
          '.OWWO.',
          'OWYYWO',
          'OWYYWO',
          '.OWWO.',
          '..OO..',
        ],
        { O: P.outline, W: '#ffffff', Y: '#f7d840' },
        5,
        4,
      )
      px(ctx, 7, 10, 2, 3, '#2d7a2d')
      break
    }
    case TileId.CAVE_FLOOR: {
      px(ctx, 0, 0, 16, 16, P.caveFloor)
      px(ctx, (2 + v * 3) % 13, 3, 3, 2, P.caveSpeck)
      px(ctx, (10 + v * 2) % 13, 7, 2, 2, P.caveSpeck)
      px(ctx, (5 + v * 4) % 13, 12, 2, 1, '#5e5a66')
      px(ctx, (1 + v * 5) % 14, 9, 1, 1, '#686472')
      break
    }
    case TileId.COAL_ORE:
    case TileId.IRON_ORE:
    case TileId.GOLD_ORE:
    case TileId.LAPIS_ORE:
    case TileId.GEM_ORE:
    case TileId.OBSIDIAN_ORE:
    case TileId.MYTHRIL_ORE:
    case TileId.STARSTEEL_ORE: {
      const rockBg =
        tile === TileId.OBSIDIAN_ORE
          ? '#3b2b52'
          : tile === TileId.MYTHRIL_ORE || tile === TileId.STARSTEEL_ORE
            ? '#3d2228'
            : '#a5abb5'
      const rockShade =
        tile === TileId.OBSIDIAN_ORE
          ? '#2a1d3d'
          : tile === TileId.MYTHRIL_ORE || tile === TileId.STARSTEEL_ORE
            ? '#2c151a'
            : '#8c929c'
      const oreCol =
        tile === TileId.COAL_ORE
          ? '#23252b'
          : tile === TileId.IRON_ORE
            ? '#e2bfa3'
            : tile === TileId.GOLD_ORE
              ? '#f7d046'
              : tile === TileId.LAPIS_ORE
                ? '#2d63eb'
                : tile === TileId.GEM_ORE
                  ? '#c454f5'
                  : tile === TileId.OBSIDIAN_ORE
                    ? '#8754cf'
                    : tile === TileId.MYTHRIL_ORE
                      ? P.mythril
                      : P.starsteel
      const oreHi =
        tile === TileId.COAL_ORE
          ? '#464a54'
          : tile === TileId.IRON_ORE
            ? '#fff0de'
            : tile === TileId.GOLD_ORE
              ? '#fff7a8'
              : tile === TileId.LAPIS_ORE
                ? '#87b4ff'
                : '#ffffff'
      // Textured Minecraft stone block base
      px(ctx, 0, 0, 16, 16, rockBg)
      px(ctx, 1, 2, 4, 2, rockShade)
      px(ctx, 9, 1, 4, 2, '#bcc2cc')
      px(ctx, 6, 6, 5, 2, rockShade)
      px(ctx, 2, 11, 4, 2, rockShade)
      px(ctx, 10, 12, 4, 2, '#bcc2cc')
      // Jagged Minecraft-style embedded mineral crystal veins (not round dots!)
      const veins: [number, number][] = [
        [2, 3],
        [9, 4],
        [5, 8],
        [10, 10],
      ]
      for (const [vx, vy] of veins) {
        px(ctx, vx, vy, 3, 2, P.outline)
        px(ctx, vx + 1, vy + 1, 3, 2, P.outline)
        px(ctx, vx, vy, 2, 2, oreCol)
        px(ctx, vx + 1, vy + 1, 2, 1, oreCol)
        px(ctx, vx, vy, 1, 1, oreHi)
      }
      break
    }
    case TileId.LAVA: {
      px(ctx, 0, 0, 16, 16, P.lavaBase)
      px(ctx, 2, 3, 5, 2, P.lavaBright)
      px(ctx, 9, 9, 5, 2, P.lavaBright)
      px(ctx, 3, 12, 4, 2, P.lavaDark)
      px(ctx, 10, 3, 3, 2, P.lavaDark)
      break
    }
    case TileId.DUNGEON_FLOOR: {
      px(ctx, 0, 0, 16, 16, P.dungeonFloor)
      px(ctx, 0, 0, 16, 1, P.dungeonDark)
      px(ctx, 0, 8, 16, 1, P.dungeonDark)
      px(ctx, 8, 0, 1, 8, P.dungeonDark)
      px(ctx, 0, 8, 1, 8, P.dungeonDark)
      px(ctx, 2, 3, 3, 1, '#543c70')
      break
    }
    case TileId.DUNGEON_WALL: {
      px(ctx, 0, 0, 16, 16, P.dungeonBrick)
      px(ctx, 0, 0, 16, 1, '#845cb0')
      px(ctx, 0, 5, 16, 1, P.outline)
      px(ctx, 0, 11, 16, 1, P.outline)
      px(ctx, 7, 0, 1, 5, P.outline)
      px(ctx, 3, 6, 1, 5, P.outline)
      px(ctx, 12, 6, 1, 5, P.outline)
      px(ctx, 0, 12, 16, 4, P.dungeonDark)
      break
    }
    case TileId.ABYSS_FLOOR: {
      px(ctx, 0, 0, 16, 16, P.abyssFloor)
      px(ctx, 2, 4, 3, 2, '#3d1e24')
      px(ctx, 10, 10, 3, 2, '#3d1e24')
      px(ctx, 7, 7, 1, 1, '#7a2525')
      break
    }
    case TileId.WOOD_FLOOR: {
      // Authentic Minecraft Oak Wood Planks (4 horizontal staggered boards with warm oak grain!)
      const tones = ['#bc9256', '#b2874c', '#c39a5d', '#ab8046']
      const joints = [
        [4, 11, 2, 9],
        [7, 2, 12, 5],
        [10, 6, 3, 13],
        [3, 12, 8, 1],
      ][v]
      for (let row = 0; row < 4; row++) {
        const y0 = row * 4
        const base = tones[(row + v) & 3]
        px(ctx, 0, y0, 16, 4, base)
        px(ctx, 0, y0, 16, 1, '#d1ab6f') // top plank highlight
        px(ctx, 0, y0 + 3, 16, 1, '#7e5a2f') // warm horizontal groove
        // Subtle grain streaks
        px(ctx, (joints[row] + 3) % 13, y0 + 1, 3, 1, '#a0763d')
        px(ctx, (joints[row] + 8) % 14, y0 + 2, 2, 1, '#c89f62')
        // Staggered vertical plank joint
        const jx = joints[row]
        px(ctx, jx, y0, 1, 4, '#7a562b')
        if (jx + 1 < 16) px(ctx, jx + 1, y0 + 1, 1, 2, '#cfa76b')
      }
      break
    }
    case TileId.STONE_FLOOR: {
      // Rich bevelled cobblestone flagstone pavers (replaces geometric concentric squares!)
      px(ctx, 0, 0, 16, 16, '#797f8a')
      // Top-left stone
      px(ctx, 1, 1, 7, 6, '#bfc5ce')
      px(ctx, 1, 1, 7, 1, '#dde2e8')
      px(ctx, 1, 1, 1, 6, '#d3d9e0')
      px(ctx, 3, 4, 2, 1, '#adb4bf')
      // Top-right stone
      px(ctx, 9, 1, 6, 6, '#b6bcc6')
      px(ctx, 9, 1, 6, 1, '#d6dce3')
      px(ctx, 12, 3, 1, 2, '#9fa6b1')
      // Bottom-left stone
      px(ctx, 1, 8, 5, 7, '#b4bac4')
      px(ctx, 1, 8, 5, 1, '#d2d8df')
      px(ctx, 3, 11, 1, 2, '#99a0ab')
      // Bottom-right stone
      px(ctx, 7, 8, 8, 7, '#c2c8d1')
      px(ctx, 7, 8, 8, 1, '#e1e6ec')
      px(ctx, 7, 8, 1, 7, '#d4dae2')
      px(ctx, 10, 11, 2, 1, '#a9b0bb')
      px(ctx, 13, 13, 1, 1, '#989faa')
      break
    }
    case TileId.OBSIDIAN_FLOOR: {
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 1, 1, 14, 14, '#3a2554')
      px(ctx, 2, 2, 12, 1, '#684594')
      px(ctx, 5, 5, 6, 6, '#503475')
      px(ctx, 7, 7, 2, 2, '#8b63bf')
      break
    }
    case TileId.WOOD_WALL: {
      // Authentic Minecraft Oak Log / Timber Wall (top growth-ring cut + grooved bark front face!)
      px(ctx, 0, 0, 16, 16, P.outline)
      // Top cut-log cap
      px(ctx, 1, 1, 14, 8, '#6f4c2a')
      px(ctx, 2, 2, 12, 6, '#c49b61')
      px(ctx, 4, 3, 8, 4, '#a67b45')
      px(ctx, 6, 4, 4, 2, '#8c6434')
      // Front bark wall face
      px(ctx, 1, 9, 14, 6, '#5c3d21')
      px(ctx, 3, 9, 2, 6, '#75502d')
      px(ctx, 7, 9, 2, 6, '#75502d')
      px(ctx, 11, 9, 2, 6, '#75502d')
      px(ctx, 1, 9, 14, 1, '#472d16')
      break
    }
    case TileId.STONE_WALL: {
      // Authentic Minecraft Cobblestone Block Wall (bevelled stone top + shadowed front bricks!)
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 1, 1, 14, 8, '#9fa6b0')
      px(ctx, 1, 1, 6, 4, '#b8bfc9')
      px(ctx, 1, 1, 6, 1, '#dde3eb')
      px(ctx, 8, 1, 7, 4, '#adb4be')
      px(ctx, 8, 1, 7, 1, '#d3d9e2')
      px(ctx, 1, 5, 14, 1, '#717782')
      px(ctx, 7, 1, 1, 8, '#717782')
      px(ctx, 1, 9, 14, 6, '#696f7a')
      px(ctx, 2, 10, 5, 4, '#7d8490')
      px(ctx, 9, 10, 5, 4, '#787f8b')
      px(ctx, 7, 9, 1, 6, '#484d57')
      break
    }
    case TileId.OBSIDIAN_WALL: {
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 1, 1, 14, 9, '#4c2f70')
      px(ctx, 1, 1, 14, 2, '#8b63bf')
      px(ctx, 1, 10, 14, 5, '#26153b')
      px(ctx, 7, 1, 1, 9, P.outline)
      break
    }
    case TileId.RAILING: {
      // Battlement wood railing for Plane +1 / +2 upper decks!
      px(ctx, 0, 0, 16, 16, P.plankBorder)
      px(ctx, 1, 1, 14, 14, P.plankBase)
      px(ctx, 0, 1, 16, 4, P.outline)
      px(ctx, 1, 2, 14, 2, '#d1ab62')
      px(ctx, 2, 5, 2, 6, P.outline)
      px(ctx, 12, 5, 2, 6, P.outline)
      px(ctx, 7, 5, 2, 6, P.outline)
      break
    }
    case TileId.SCAFFOLD: {
      px(ctx, 0, 0, 16, 16, '#876335')
      px(ctx, 1, 1, 14, 14, '#ba9156')
      px(ctx, 3, 3, 10, 10, '#6a4b25')
      px(ctx, 4, 4, 8, 8, '#ba9156')
      // Cross braces
      for (let i = 2; i < 14; i++) {
        px(ctx, i, i, 1, 1, P.outline)
        px(ctx, 15 - i, i, 1, 1, P.outline)
      }
      break
    }
    case TileId.BRIDGE: {
      px(ctx, 0, 0, 16, 16, P.waterBase)
      px(ctx, 0, 1, 16, 14, P.outline)
      for (let x = 1; x < 15; x += 3) {
        px(ctx, x, 2, 2, 12, P.plankBase)
        px(ctx, x, 2, 2, 2, P.plankHighlight)
      }
      break
    }
    case TileId.DOOR_CLOSED: {
      px(ctx, 0, 0, 16, 16, P.plankBase)
      px(ctx, 2, 1, 12, 14, P.outline)
      px(ctx, 3, 2, 10, 12, '#b98245')
      px(ctx, 4, 3, 8, 4, '#94622d')
      px(ctx, 4, 8, 8, 5, '#94622d')
      px(ctx, 10, 8, 2, 2, P.gold)
      break
    }
    case TileId.DOOR_OPEN: {
      px(ctx, 0, 0, 16, 16, P.plankBase)
      px(ctx, 1, 1, 4, 14, P.outline)
      px(ctx, 2, 2, 2, 12, '#b98245')
      break
    }
    case TileId.STAIRS_DOWN: {
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 1, 1, 14, 14, '#2a2b33')
      px(ctx, 2, 2, 12, 3, '#c4cad2')
      px(ctx, 3, 6, 10, 3, '#8e949e')
      px(ctx, 4, 10, 8, 3, '#585c66')
      px(ctx, 5, 13, 6, 2, '#18181f')
      break
    }
    case TileId.STAIRS_UP: {
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 1, 1, 14, 14, '#e6f0ff')
      px(ctx, 2, 11, 12, 3, '#9ba6b5')
      px(ctx, 3, 8, 10, 3, '#c2ccd9')
      px(ctx, 4, 5, 8, 3, '#e2ebf7')
      px(ctx, 5, 2, 6, 3, '#ffffff')
      break
    }
    case TileId.LADDER_UP: {
      px(ctx, 0, 0, 16, 16, P.plankBase)
      px(ctx, 1, 1, 14, 14, P.plankBorder)
      px(ctx, 2, 2, 12, 12, P.plankBase)
      // Vertical rails + rungs + crisp upward chevron
      px(ctx, 3, 1, 3, 14, P.outline)
      px(ctx, 10, 1, 3, 14, P.outline)
      px(ctx, 4, 2, 1, 12, '#e2bd72')
      px(ctx, 11, 2, 1, 12, '#e2bd72')
      for (const ry of [3, 7, 11]) {
        px(ctx, 4, ry, 8, 2, P.outline)
        px(ctx, 5, ry, 6, 1, '#f0ce82')
      }
      // Subtle glowing upward arrow tip
      px(ctx, 7, 1, 2, 1, '#fff5a3')
      break
    }
    case TileId.LADDER_DOWN: {
      px(ctx, 0, 0, 16, 16, P.outline)
      px(ctx, 2, 2, 12, 12, '#281e15')
      px(ctx, 3, 1, 3, 14, P.outline)
      px(ctx, 10, 1, 3, 14, P.outline)
      px(ctx, 4, 2, 1, 12, '#c89e52')
      px(ctx, 11, 2, 1, 12, '#c89e52')
      for (const ry of [3, 7, 11]) {
        px(ctx, 4, ry, 8, 2, P.outline)
        px(ctx, 5, ry, 6, 1, '#dcb467')
      }
      px(ctx, 7, 14, 2, 1, '#85d6ff')
      break
    }
    case TileId.TORCH_TILE: {
      px(ctx, 6, 7, 4, 8, P.outline)
      px(ctx, 7, 8, 2, 6, '#966537')
      px(ctx, 5, 3, 6, 5, P.outline)
      px(ctx, 6, 4, 4, 3, '#ff9f2e')
      px(ctx, 7, 4, 2, 2, '#fff7a8')
      break
    }
    case TileId.VOID:
    default:
      break
  }

  return canvas
}

function createFurnitureSprite(type: FurnitureType): SpriteCanvas | null {
  const c = makeCanvas(16, 16)
  if (!c) return null
  const { canvas, ctx } = c
  const P = PALETTE

  switch (type) {
    case 'workbench':
      // Authentic Minecraft Crafting Table (3x3 dark grid oak worktop + hanging tools on side!)
      drawPixelGrid(
        ctx,
        [
          '.OOOOOOOOOOOOOO.',
          '.ODDDDDDDDDDDDO.',
          '.ODLLDLLDLLDLDO.',
          '.ODDDDDDDDDDDDO.',
          '.ODLLDLLDLLDLDO.',
          '.ODDDDDDDDDDDDO.',
          '.ODLLDLLDLLDLDO.',
          '.OOOOOOOOOOOOOO.',
          '.OBBSMMBBBBBBSO.',
          '.OBBSBBBBBBBHSO.',
          '.OBBSMBBBBBBHSO.',
          '.OBBBBBBBBBBBBO.',
          '.OOBBBBBBBBBBOO.',
          '..OOOOOOOOOOOO..',
        ],
        {
          O: P.outline,
          D: '#6e4926',
          L: '#cfa366',
          B: '#9e7140',
          S: '#57391c',
          M: '#cfd6e0',
          H: '#7c532c',
        },
        0,
        1,
      )
      break
    case 'furnace':
      drawPixelGrid(
        ctx,
        [
          '....OOOOOOOO....',
          '..OOSSSSSSSSOO..',
          '.OSSLSSSSSSSSSO.',
          '.OSLLSSSSSSSSSO.',
          '.OSSSSSSSSSSSSO.',
          '.OSSSOOOOOOSSSO.',
          '.OSSODDDDDDOSSO.',
          '.OSSODFFFDDESSO.',
          '.OSSODFFFFDOSSO.',
          '.OSSOODDDDOOSSO.',
          '.OSSSSSSSSSSSSO.',
          '.OODDDDDDDDDDOO.',
          '..OOOOOOOOOOOO..',
        ],
        {
          O: P.outline,
          S: P.furnaceStone,
          L: '#e5e0d4',
          D: P.furnaceDark,
          F: P.ovenGlow,
          E: '#f7d046',
        },
        0,
        2,
      )
      break
    case 'oven':
      drawPixelGrid(
        ctx,
        [
          '......OOOO......',
          '.....OOMMOO.....',
          '..OOOOOOOOOOOO..',
          '.OMMMMMMMMMMMMO.',
          '.OMLLMMMMMMMMMO.',
          '.OMMMMMMMMMMMMO.',
          '.OMMOOOOOOOOOMO.',
          '.OMMODDDDDDOMMO.',
          '.OMMODFFFFDOMMO.',
          '.OMMOOOOOOOOOMO.',
          '.OMMMMMMMMMMMMO.',
          '.OODDDDDDDDDDOO.',
          '..OOOOOOOOOOOO..',
        ],
        {
          O: P.outline,
          M: P.ovenMetal,
          L: '#b1b6c2',
          D: '#353840',
          F: P.ovenGlow,
        },
        0,
        2,
      )
      break
    case 'anvil':
      drawPixelGrid(
        ctx,
        [
          '................',
          '..OOOOOOOOOOOO..',
          '.OLLLLLLLLLLLLO.',
          '.OMMMMMMMMMMMMO.',
          '..OOOMMMMMMOOO..',
          '....OODDDDOO....',
          '.....ODDDDO.....',
          '....OODDDDOO....',
          '..OODDDDDDDDOO..',
          '.ODDDDDDDDDDDDO.',
          '..OOOOOOOOOOOO..',
        ],
        { O: P.outline, L: '#c8d0db', M: P.anvilTop, D: P.anvilBase },
        0,
        3,
      )
      break
    case 'chest':
      drawPixelGrid(
        ctx,
        [
          '..OOOOOOOOOOOO..',
          '.OTTTTTTTTTTTTO.',
          '.OTLLTTTTTTTTTO.',
          '.OTTTTTTTTTTTTO.',
          '.OOOOOOOOOOOOOO.',
          '.OBBBBBOOBBBBBO.',
          '.OBBBBOGGOBBBBO.',
          '.OBBBBBOOBBBBBO.',
          '.OBBBBBBBBBBBBO.',
          '.OODDDDDDDDDDOO.',
          '..OOOOOOOOOOOO..',
        ],
        {
          O: P.outline,
          T: P.chestTop,
          L: '#f7f2d2',
          B: P.chestBody,
          D: P.chestDark,
          G: P.gold,
        },
        0,
        3,
      )
      break
    case 'lantern':
      drawPixelGrid(
        ctx,
        [
          '.....OOOOOO.....',
          '....O..OO..O....',
          '...OOOOOOOOOO...',
          '...OOGGGGGGOO...',
          '...OGGWWWWGGO...',
          '...OGWWWWWGG0...',
          '...OGGWWWWGGO...',
          '...OOGGGGGGOO...',
          '...OOOOOOOOOO...',
          '....OODDDDOO....',
          '.....OOOOOO.....',
        ],
        {
          O: P.outline,
          G: P.lanternGlow,
          W: P.lanternCore,
          D: '#4a4e57',
          '0': P.outline,
        },
        0,
        3,
      )
      break
    case 'bed':
      drawPixelGrid(
        ctx,
        [
          '................',
          '.OOOOOOOOOOOOOO.',
          '.ORRRRRRRROWWWO.',
          '.ORRRRRRRROWWWO.',
          '.ORRRRRRRROWWWO.',
          '.ODDDDDDDDOGGGO.',
          '.OOOOOOOOOOOOOO.',
          '.OBO........OBO.',
          '..O..........O..',
        ],
        {
          O: P.outline,
          R: P.bedRed,
          D: P.bedRedDark,
          W: P.bedPillow,
          G: '#cfd4e0',
          B: '#7a5230',
        },
        0,
        4,
      )
      break
    case 'enchanter':
      drawPixelGrid(
        ctx,
        [
          '....OOOOOOOO....',
          '...OPPPPPPPPO...',
          '..OPGWWGGWWGPO..',
          '.OOPPPPPPPPPPOO.',
          '.ODDDDDDDDDDDDO.',
          '.ODGDDDDDDDDGDO.',
          '.ODDDDDDDDDDDDO.',
          '.OODDDDDDDDDDOO.',
          '..OOOOOOOOOOOO..',
        ],
        {
          O: P.outline,
          P: '#7b43b8',
          G: '#e787ff',
          W: '#ffffff',
          D: '#382054',
        },
        0,
        4,
      )
      break
    case 'loom':
      drawPixelGrid(
        ctx,
        [
          '..OOOOOOOOOOOO..',
          '.OBWWWWWWWWWWBO.',
          '.OBWRWRWRWRWRBO.',
          '.OBBWWWWWWWWBBO.',
          '.OBBWRWRWRWRBBO.',
          '.OBBBBBBBBBBBBO.',
          '.OBO........OBO.',
          '..O..........O..',
        ],
        { O: P.outline, B: '#94653a', W: '#ebe7da', R: '#cf4848' },
        0,
        4,
      )
      break
    case 'turret':
      drawPixelGrid(
        ctx,
        [
          '.....OOOOOO.....',
          '....OCCCCCCOO...',
          '...OCCWWWWCCO...',
          '...OCCWWWWCCO...',
          '....OCCCCCCOO...',
          '....OSSSSSSO....',
          '...OSSSSSSSSO...',
          '..OSSSSSSSSSSO..',
          '..ODDDDDDDDDDO..',
          '...OOOOOOOOOO...',
        ],
        {
          O: P.outline,
          C: P.thunderCyan,
          W: '#ffffff',
          S: '#98a0ad',
          D: '#4c515c',
        },
        0,
        3,
      )
      break
    case 'spawner':
      drawPixelGrid(
        ctx,
        [
          '..OOOOOOOOOOOO..',
          '.OODDDDDDDDDDOO.',
          '.ODORRRDDRRRODO.',
          '.ODORRRDDRRRODO.',
          '.ODODDDDDDDDODO.',
          '.ODODDRRRRDDOOO.',
          '.ODODDDDDDDDODO.',
          '.OODDDDDDDDDDOO.',
          '..OOOOOOOOOOOO..',
        ],
        { O: P.outline, D: '#2c1f38', R: '#e33b49' },
        0,
        4,
      )
      break
  }

  return canvas
}

function createHeroSprite(
  tunic: string,
  hair: string,
  dir: Direction,
  frame: number,
  armorColor: string | null,
): SpriteCanvas {
  const c = makeCanvas(16, 16)
  if (!c) return {} as SpriteCanvas
  const { canvas, ctx } = c
  const P = PALETTE
  const body = armorColor ?? tunic
  const f = frame & 3
  // 4-frame smooth stride cycle: 0 = stand, 1 = left stride, 2 = stand, 3 = right stride
  const leftStep = f === 1 ? 1 : f === 3 ? -1 : 0
  const bob = f === 1 || f === 3 ? -1 : 0
  const skin = '#f2c19b'
  const skinShade = '#d99e75'
  const boot = '#3b2b20'

  // Rounded Minicraft+ Revived head with flowing hair locks (matching banner & gameplay ref!)
  px(ctx, 4, 1 + bob, 8, 1, P.outline)
  px(ctx, 3, 2 + bob, 10, 5, P.outline)
  px(ctx, 4, 7 + bob, 8, 1, P.outline)
  px(ctx, 4, 2 + bob, 8, 5, hair)
  px(ctx, 5, 2 + bob, 4, 1, '#ffffff28') // hair sheen

  if (dir === 'down') {
    px(ctx, 5, 4 + bob, 6, 3, skin)
    px(ctx, 5, 6 + bob, 6, 1, skinShade)
    px(ctx, 5, 4 + bob, 1, 1, hair) // bangs left
    px(ctx, 10, 4 + bob, 1, 1, hair) // bangs right
    px(ctx, 6, 5 + bob, 1, 1, P.outline)
    px(ctx, 9, 5 + bob, 1, 1, P.outline)
  } else if (dir === 'left') {
    px(ctx, 4, 4 + bob, 4, 3, skin)
    px(ctx, 4, 6 + bob, 4, 1, skinShade)
    px(ctx, 5, 5 + bob, 1, 1, P.outline)
    px(ctx, 8, 3 + bob, 3, 4, hair) // back hair sweep
  } else if (dir === 'right') {
    px(ctx, 8, 4 + bob, 4, 3, skin)
    px(ctx, 8, 6 + bob, 4, 1, skinShade)
    px(ctx, 10, 5 + bob, 1, 1, P.outline)
    px(ctx, 5, 3 + bob, 3, 4, hair) // back hair sweep
  } else {
    // Facing up: full textured hair back + neck collar
    px(ctx, 4, 6 + bob, 8, 1, '#00000028')
  }

  // Armor helmet brow & sheen
  if (armorColor) {
    px(ctx, 4, 2 + bob, 8, 2, armorColor)
    px(ctx, 5, 2 + bob, 3, 1, '#ffffff99')
  }

  // Adventurer tunic torso + arms swinging opposite legs + belt buckle
  px(ctx, 3, 8 + bob, 10, 4, P.outline)
  px(ctx, 4, 8 + bob, 8, 4, body)
  px(ctx, 5, 8 + bob, 3, 2, '#ffffff2e') // shoulder highlight
  px(ctx, 4, 11 + bob, 8, 1, '#2c221b') // leather belt
  px(ctx, 7, 11 + bob, 2, 1, '#e8c45a') // belt buckle

  // Swinging arms / hands
  const armL = 9 + bob - leftStep
  const armR = 9 + bob + leftStep
  px(ctx, 2, armL, 2, 3, P.outline)
  px(ctx, 3, armL + 1, 1, 1, skin)
  px(ctx, 12, armR, 2, 3, P.outline)
  px(ctx, 12, armR + 1, 1, 1, skin)

  // Striding boots (4-frame smooth walk!)
  const legLH = leftStep === 1 ? 4 : leftStep === -1 ? 2 : 3
  const legRH = leftStep === -1 ? 4 : leftStep === 1 ? 2 : 3
  px(ctx, 4, 12, 3, legLH, P.outline)
  px(ctx, 9, 12, 3, legRH, P.outline)
  px(ctx, 5, 12, 1, Math.max(1, legLH - 1), boot)
  px(ctx, 10, 12, 1, Math.max(1, legRH - 1), boot)

  return canvas
}

function createMobSprite(kind: MobKind, frame: number): SpriteCanvas | null {
  const c = makeCanvas(16, 16)
  if (!c) return null
  const { canvas, ctx } = c
  const P = PALETTE
  const bob = frame % 2

  switch (kind) {
    case 'zombie':
      // Classic Minicraft+ Revived zombie matching banner!
      px(ctx, 4, 1 + bob, 8, 6, P.outline)
      px(ctx, 5, 2 + bob, 6, 4, '#205226')
      px(ctx, 5, 4 + bob, 6, 2, '#5cc95c')
      px(ctx, 6, 4 + bob, 1, 1, P.outline)
      px(ctx, 9, 4 + bob, 1, 1, P.outline)
      px(ctx, 2, 7 + bob, 12, 5, P.outline)
      px(ctx, 4, 8 + bob, 8, 3, '#88de8f')
      px(ctx, 3, 8 + bob, 2, 2, '#5cc95c') // outstretched hands
      px(ctx, 11, 8 + bob, 2, 2, '#5cc95c')
      px(ctx, 4, 12, 3, 3 - bob, P.outline)
      px(ctx, 9, 12, 3, 2 + bob, P.outline)
      px(ctx, 5, 12, 1, 2 - bob, '#3d8244')
      px(ctx, 10, 12, 1, 1 + bob, '#3d8244')
      break
    case 'slime': {
      // Plump glossy mint-green Slime matching minicraft-plus-banner.png!
      const sy = bob ? 5 : 7
      const sh = bob ? 8 : 6
      px(ctx, 4, sy, 8, sh, P.outline)
      px(ctx, 2, sy + 2, 12, sh - 2, P.outline)
      px(ctx, 3, sy + 1, 10, sh - 1, P.outline)
      px(ctx, 4, sy + 1, 8, sh - 2, '#8de6a2')
      px(ctx, 3, sy + 2, 10, sh - 3, '#8de6a2')
      px(ctx, 4, sy + sh - 2, 8, 1, '#5bbf76') // bottom rim shading
      px(ctx, 5, sy + 2, 2, 1, '#ffffff') // glossy highlight
      px(ctx, 6, sy + 4, 1, 1, P.outline)
      px(ctx, 10, sy + 4, 1, 1, P.outline)
      break
    }
    case 'skeleton':
      px(ctx, 4, 1 + bob, 8, 6, P.outline)
      px(ctx, 5, 2 + bob, 6, 4, '#eef0f5')
      px(ctx, 6, 4 + bob, 1, 1, P.outline)
      px(ctx, 9, 4 + bob, 1, 1, P.outline)
      px(ctx, 4, 7 + bob, 8, 5, P.outline)
      px(ctx, 5, 8 + bob, 6, 3, '#c8ced8')
      px(ctx, 6, 9 + bob, 4, 1, P.outline)
      // Tiny bow at side
      px(ctx, 12, 5 + bob, 2, 6, '#8f6032')
      px(ctx, 5, 12, 2, 3, P.outline)
      px(ctx, 9, 12, 2, 3, P.outline)
      break
    case 'creeper':
      px(ctx, 4, 1 + bob, 8, 7, P.outline)
      px(ctx, 5, 2 + bob, 6, 5, '#4ac94a')
      px(ctx, 6, 3 + bob, 1, 2, P.outline)
      px(ctx, 9, 3 + bob, 1, 2, P.outline)
      px(ctx, 7, 5 + bob, 2, 2, P.outline)
      px(ctx, 5, 8 + bob, 6, 5, P.outline)
      px(ctx, 6, 8 + bob, 4, 4, '#38a638')
      px(ctx, 4, 12, 3, 3, P.outline)
      px(ctx, 9, 12, 3, 3, P.outline)
      break
    case 'snake':
      px(ctx, 2, 7 + bob, 12, 6, P.outline)
      px(ctx, 3, 8 + bob, 10, 4, '#3d9e54')
      px(ctx, 5, 9 + bob, 2, 2, '#96f07a')
      px(ctx, 9, 9 + bob, 2, 2, '#96f07a')
      px(ctx, 10, 5 + bob, 4, 4, P.outline)
      px(ctx, 11, 6 + bob, 2, 2, '#5bd46e')
      px(ctx, 12, 6 + bob, 1, 1, '#f7d046')
      px(ctx, 14, 7 + bob, 2, 1, '#e63946')
      break
    case 'knight':
      px(ctx, 4, 1 + bob, 8, 6, P.outline)
      px(ctx, 5, 2 + bob, 6, 4, '#7d629e')
      px(ctx, 6, 4 + bob, 4, 1, '#ff5978')
      px(ctx, 3, 7 + bob, 10, 6, P.outline)
      px(ctx, 4, 8 + bob, 8, 4, '#5a4378')
      px(ctx, 12, 4 + bob, 2, 8, '#dce3ed')
      px(ctx, 4, 13, 3, 2, P.outline)
      px(ctx, 9, 13, 3, 2, P.outline)
      break
    case 'sheep':
      px(ctx, 2, 5 + bob, 12, 8, P.outline)
      px(ctx, 3, 6 + bob, 10, 6, '#f2f0e6')
      px(ctx, 4, 7 + bob, 3, 2, '#ffffff')
      px(ctx, 10, 7 + bob, 3, 3, '#443d38')
      px(ctx, 11, 8 + bob, 1, 1, '#ffffff')
      px(ctx, 4, 13, 2, 2, P.outline)
      px(ctx, 10, 13, 2, 2, P.outline)
      break
    case 'cow':
      px(ctx, 2, 5 + bob, 12, 8, P.outline)
      px(ctx, 3, 6 + bob, 10, 6, '#7a5233')
      px(ctx, 5, 7 + bob, 3, 3, '#f2eee4')
      px(ctx, 10, 6 + bob, 3, 4, '#54351e')
      px(ctx, 11, 7 + bob, 1, 1, '#ffffff')
      px(ctx, 4, 13, 2, 2, P.outline)
      px(ctx, 10, 13, 2, 2, P.outline)
      break
    case 'pig':
      px(ctx, 2, 6 + bob, 12, 7, P.outline)
      px(ctx, 3, 7 + bob, 10, 5, '#f29cb0')
      px(ctx, 10, 8 + bob, 3, 3, '#f7bdd0')
      px(ctx, 11, 9 + bob, 1, 1, P.outline)
      px(ctx, 4, 13, 2, 2, P.outline)
      px(ctx, 10, 13, 2, 2, P.outline)
      break
  }

  return canvas
}

function createBossSprite(kind: BossKind): SpriteCanvas | null {
  const c = makeCanvas(32, 32)
  if (!c) return null
  const { canvas, ctx } = c
  const P = PALETTE

  if (kind === 'air_wizard') {
    // Arch Mage — floating robed storm sorcerer with golden crown & wind aura!
    px(ctx, 8, 2, 16, 4, P.outline)
    px(ctx, 10, 3, 12, 2, P.gold)
    px(ctx, 14, 1, 4, 3, '#7ce8ff')
    // Hood & glowing eyes
    px(ctx, 7, 6, 18, 10, P.outline)
    px(ctx, 9, 7, 14, 8, '#e8f4ff')
    px(ctx, 10, 10, 12, 4, '#1b263b')
    px(ctx, 12, 11, 2, 2, '#5be7ff')
    px(ctx, 18, 11, 2, 2, '#5be7ff')
    // Billowing storm robe
    px(ctx, 5, 16, 22, 12, P.outline)
    px(ctx, 7, 17, 18, 10, '#6db6f5')
    px(ctx, 12, 17, 8, 10, '#f2e880')
    px(ctx, 3, 18, 4, 6, '#cde8ff')
    px(ctx, 25, 18, 4, 6, '#cde8ff')
  } else if (kind === 'obsidian_knight') {
    // Towering horned obsidian armor colossus with glowing violet claymore
    px(ctx, 6, 2, 4, 6, P.outline)
    px(ctx, 22, 2, 4, 6, P.outline)
    px(ctx, 7, 3, 2, 4, P.obsidianShine)
    px(ctx, 23, 3, 2, 4, P.obsidianShine)
    px(ctx, 8, 5, 16, 10, P.outline)
    px(ctx, 10, 6, 12, 8, '#36214f')
    px(ctx, 11, 10, 10, 2, '#ff4d88')
    // Massive pauldrons & chestplate
    px(ctx, 4, 15, 24, 12, P.outline)
    px(ctx, 6, 16, 20, 10, '#2a1840')
    px(ctx, 12, 18, 8, 6, '#9654eb')
    px(ctx, 14, 19, 4, 4, '#ff85d0')
    // Claymore on right
    px(ctx, 27, 4, 4, 20, P.outline)
    px(ctx, 28, 5, 2, 18, '#e39eff')
  } else if (kind === 'magma_wyrm') {
    // Fiery abyssal dragon head
    px(ctx, 4, 4, 24, 22, P.outline)
    px(ctx, 6, 6, 20, 18, '#9e2112')
    px(ctx, 8, 8, 16, 14, '#e84c1e')
    px(ctx, 9, 10, 4, 4, '#fff799')
    px(ctx, 19, 10, 4, 4, '#fff799')
    px(ctx, 10, 11, 2, 2, P.outline)
    px(ctx, 20, 11, 2, 2, P.outline)
    px(ctx, 10, 18, 12, 4, '#ffb738')
    px(ctx, 11, 18, 2, 2, '#ffffff')
    px(ctx, 19, 18, 2, 2, '#ffffff')
  } else {
    // Frost Titan — crystalline mountain giant
    px(ctx, 7, 2, 18, 11, P.outline)
    px(ctx, 9, 4, 14, 8, '#9be0ff')
    px(ctx, 11, 7, 3, 2, '#1d3557')
    px(ctx, 18, 7, 3, 2, '#1d3557')
    px(ctx, 4, 13, 24, 15, P.outline)
    px(ctx, 6, 15, 20, 11, '#5ca8e6')
    px(ctx, 10, 16, 12, 8, '#d9f4ff')
    px(ctx, 13, 18, 6, 4, '#ffffff')
  }
  return canvas
}

function createHudSprites(): SpriteAtlas['hud'] {
  const P = PALETTE
  const make = (rows: string[], colors: Record<string, string>) => {
    const c = makeCanvas(rows[0].length, rows.length)
    if (!c) return {} as SpriteCanvas
    drawPixelGrid(c.ctx, rows, colors)
    return c.canvas
  }

  // Authentic 9x9 Minecraft pixel heart
  const heartShape = [
    '.OO...OO.',
    'ORRO.ORRO',
    'ORHROORRO',
    'ORRRRRRRO',
    'ORRRRRRRO',
    '.ORRRRRO.',
    '..ORRRO..',
    '...ORO...',
    '....O....',
  ]
  const heartFull = make(heartShape, {
    O: '#141013',
    R: '#e02424',
    H: '#ff9c9c',
  })
  const heartHalf = make(
    [
      '.OO...OO.',
      'ORRO.O..O',
      'ORHROO..O',
      'ORRRRO..O',
      'ORRRRO..O',
      '.ORRRO.O.',
      '..ORROO..',
      '...ORO...',
      '....O....',
    ],
    { O: '#141013', R: '#e02424', H: '#ff9c9c' },
  )
  const heartEmpty = make(heartShape, {
    O: '#141013',
    R: '#2e1f22',
    H: '#3d2a2e',
  })

  const boltShape = [
    '...OOO.',
    '..OYYO.',
    '.OYHYO.',
    'OYYYYOO',
    'OOYYYOO',
    '..OYYO.',
    '.OYO...',
    '.OO....',
  ]
  const staminaFull = make(boltShape, {
    O: P.outline,
    Y: P.staminaYellow,
    H: P.staminaHi,
  })
  const staminaEmpty = make(boltShape, {
    O: P.outline,
    Y: '#443e23',
    H: '#57502f',
  })

  // Authentic 9x9 Minecraft roasted drumstick hunger icon
  const hungerShape = [
    '....OOO..',
    '...OMHMO.',
    '..OMHMMMO',
    '..OMMMMMO',
    '...OMMMO.',
    '..OBBOO..',
    '.OBBO....',
    '.OBO.....',
    '..O......',
  ]
  const hungerFull = make(hungerShape, {
    O: '#1a110a',
    M: '#c96f2d',
    H: '#f5b067',
    B: '#efe5d1',
  })
  const hungerEmpty = make(hungerShape, {
    O: '#1a110a',
    M: '#3b2b20',
    H: '#4a3629',
    B: '#595046',
  })

  // Authentic 9x9 Minecraft swim bubble
  const bubbleFull = make(
    [
      '..OOOOO..',
      '.OLLLLBO.',
      'OLWWLLBBO',
      'OLWLLBBBO',
      'OLLBBBBBO',
      'OBBBBBBBO',
      'OBBBBDDDO',
      '.OBDDDDO.',
      '..OOOOO..',
    ],
    {
      O: '#0f2847',
      L: '#8ce2ff',
      W: '#ffffff',
      B: '#3da5f5',
      D: '#1d69b8',
    },
  )

  // Authentic 9x9 Minecraft iron armor chestplate icon
  const armorFull = make(
    [
      '.OO...OO.',
      'OLLO.OLLO',
      'OLLLOLLLO',
      'OLHLLLLLO',
      '.OLLLLLO.',
      '.OLDDDLO.',
      '.OLDDDLO.',
      '.OODDDDO.',
      '..OOOOO..',
    ],
    {
      O: '#17191f',
      L: '#cfd6e0',
      H: '#ffffff',
      D: '#8b94a3',
    },
  )

  const backpack = make(
    [
      '....OOOOOOOO....',
      '...OBBBBBBBBO...',
      '..OBBLLLLLLBBO..',
      '.OBBBBBBBBBBBBO.',
      '.OBBBOOOOOOBBBO.',
      '.OBBBOBBBBOOBBO.',
      '.OBBBBBWWBBBBBO.',
      '.OBBBBBBBBBBBBO.',
      '.OBBDDDDDDDDBBO.',
      '.OBBDDDDDDDDBBO.',
      '..OODDDDDDDDOO..',
      '...OOOOOOOOOO...',
    ],
    { O: P.outline, B: '#b87d3b', L: '#dea55d', D: '#8c5a24', W: '#f2f2f2' },
  )

  const boat = make(
    [
      '................',
      '..OOOOOOOOOOOO..',
      '.OBLLLLLLLLLLBO.',
      'OBBDDDDDDDDDDBBO',
      'OBBDDDDDDDDDDBBO',
      '.OBBBBBBBBBBBBO.',
      '..OOOOOOOOOOOO..',
      '................',
    ],
    { O: P.outline, B: '#946231', L: '#c99357', D: '#613e1c' },
  )

  return {
    heartFull,
    heartHalf,
    heartEmpty,
    staminaFull,
    staminaEmpty,
    hungerFull,
    hungerEmpty,
    bubbleFull,
    armorFull,
    backpack,
    boat,
  }
}

function createItemIcons(): Record<string, SpriteCanvas> {
  const icons: Record<string, SpriteCanvas> = {}
  const P = PALETTE
  const tierColor: Record<string, string> = {
    wood: '#b8864b',
    rock: '#aeb5bf',
    iron: '#dfe4eb',
    gold: '#f7d046',
    gem: '#d067ff',
    obsidian: '#6840a8',
    starsteel: '#fff08a',
  }

  const makeTool = (id: string, kind: string, headColor: string) => {
    const c = makeCanvas(16, 16)
    if (!c) return
    const { canvas, ctx } = c
    if (kind === 'sword') {
      drawPixelGrid(
        ctx,
        [
          '...........OOO..',
          '..........OCHO..',
          '.........OCHCO..',
          '........OCHCO...',
          '.......OCHCO....',
          '......OCHCO.....',
          '.....OCHCO......',
          '...OOCHCO.......',
          '..OGGGGO........',
          '...OOGBO........',
          '....OBBO........',
          '...OBBO.........',
          '..OBBO..........',
          '..OOO...........',
        ],
        { O: P.outline, C: headColor, H: '#ffffff', G: '#7a5a3a', B: '#5e3f23' },
        0,
        1,
      )
    } else if (kind === 'pickaxe') {
      drawPixelGrid(
        ctx,
        [
          '....OOOOOOOO....',
          '..OOCCHHHCCOO...',
          '.OCCCBBBBCCCOO..',
          '.OO..OBBO..OOO..',
          '.....OBBO...OO..',
          '.....OBBO.......',
          '.....OBBO.......',
          '.....OBBO.......',
          '.....OBBO.......',
          '.....OBBO.......',
          '.....OBBO.......',
          '.....OOOO.......',
        ],
        { O: P.outline, C: headColor, H: '#ffffff', B: '#855830' },
        0,
        2,
      )
    } else if (kind === 'axe') {
      drawPixelGrid(
        ctx,
        [
          '.....OOOOOO.....',
          '....OCCHHCCO....',
          '...OCCCHCCCO....',
          '...OCCCOBBO.....',
          '....OOOOBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OOOO.....',
        ],
        { O: P.outline, C: headColor, H: '#ffffff', B: '#855830' },
        0,
        2,
      )
    } else if (kind === 'shovel') {
      drawPixelGrid(
        ctx,
        [
          '.....OOOOOO.....',
          '....OCCHHCCO....',
          '....OCCCCCCO....',
          '.....OCCCCO.....',
          '......OBBO......',
          '......OBBO......',
          '......OBBO......',
          '......OBBO......',
          '......OBBO......',
          '......OBBO......',
          '......OOOO......',
        ],
        { O: P.outline, C: headColor, H: '#ffffff', B: '#855830' },
        0,
        2,
      )
    } else if (kind === 'hoe') {
      drawPixelGrid(
        ctx,
        [
          '...OOOOOOOO.....',
          '..OCCHHHCCCO....',
          '..OOO..OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OBBO.....',
          '.......OOOO.....',
        ],
        { O: P.outline, C: headColor, H: '#ffffff', B: '#855830' },
        0,
        3,
      )
    } else if (kind === 'bow') {
      drawPixelGrid(
        ctx,
        [
          '.....OOO........',
          '....OBBBO.......',
          '...OBO.SWO......',
          '..OBO...SWO.....',
          '..OBO....SWO....',
          '..OBO...SWO.....',
          '...OBO.SWO......',
          '....OBBBO.......',
          '.....OOO........',
        ],
        { O: P.outline, B: headColor, S: '#e5e5e5', W: '#c4c4c4' },
        2,
        3,
      )
    }
    icons[id] = canvas
  }

  for (const [tier, col] of Object.entries(tierColor)) {
    for (const kind of ['sword', 'pickaxe', 'axe', 'shovel', 'hoe', 'bow']) {
      makeTool(`${tier}_${kind}`, kind, col)
    }
  }

  const makeSimpleIcon = (id: string, draw: (ctx: CanvasRenderingContext2D) => void) => {
    const c = makeCanvas(16, 16)
    if (!c) return
    draw(c.ctx)
    icons[id] = c.canvas
  }

  // Power Glove (classic Minicraft!)
  makeSimpleIcon('power_glove', (ctx) => {
    px(ctx, 4, 4, 8, 9, P.outline)
    px(ctx, 5, 5, 6, 7, '#e07a38')
    px(ctx, 5, 3, 2, 3, P.outline)
    px(ctx, 8, 2, 2, 4, P.outline)
    px(ctx, 11, 4, 2, 4, P.outline)
    px(ctx, 6, 8, 4, 2, P.gold)
  })

  // Fishing Rod & Grapple Ladder
  makeSimpleIcon('fishing_rod', (ctx) => {
    px(ctx, 3, 11, 2, 3, '#855830')
    px(ctx, 5, 9, 2, 3, '#855830')
    px(ctx, 7, 7, 2, 3, '#a67242')
    px(ctx, 9, 4, 2, 4, '#c48f5a')
    px(ctx, 11, 4, 1, 8, '#dce9ff')
    px(ctx, 10, 11, 3, 3, '#e63946')
  })
  makeSimpleIcon('grapple_ladder', (ctx) => {
    px(ctx, 4, 2, 2, 12, '#e2bd72')
    px(ctx, 10, 2, 2, 12, '#e2bd72')
    px(ctx, 4, 4, 8, 2, P.gold)
    px(ctx, 4, 8, 8, 2, P.gold)
    px(ctx, 4, 12, 8, 2, P.gold)
    px(ctx, 6, 1, 4, 2, P.thunderCyan)
  })

  // Resources, food, potions, armor
  const resColors: Record<string, [string, string]> = {
    wood: ['#9e6d3d', '#c7935b'],
    stone: ['#9ca3ad', '#cfd6e0'],
    coal: ['#2b2d34', '#555863'],
    iron_ore: ['#c29d8a', '#e8c8b7'],
    iron_bar: ['#d2d9e3', '#ffffff'],
    gold_ore: ['#d9a82b', '#ffe678'],
    gold_bar: ['#f5cc38', '#fff5a3'],
    lapis: ['#2e5ce6', '#7ba4ff'],
    gem: ['#b842f5', '#f3b3ff'],
    obsidian_shard: ['#4c2875', '#9660d6'],
    mythril_bar: ['#3cc7be', '#a6fff8'],
    starsteel_bar: ['#f2ce46', '#ffffff'],
    thunder_crystal: ['#3ac8eb', '#ffffff'],
    string: ['#e8e8e8', '#ffffff'],
    cloth: ['#ded8c8', '#ffffff'],
    leather: ['#965b33', '#bf7c4b'],
    snake_scale: ['#3da654', '#87f092'],
    slime: ['#7de094', '#c9ffd4'],
    bone: ['#e2e6ed', '#ffffff'],
    arrow: ['#c4975a', '#e8eef5'],
    wheat: ['#e6bc3e', '#fff099'],
    apple: ['#d92b2b', '#ff8585'],
    bread: ['#c78d42', '#e8b972'],
    apple_pie: ['#d17a36', '#f2ba72'],
    raw_meat: ['#d44854', '#f28d95'],
    cooked_meat: ['#8c4527', '#bd6842'],
    fish: ['#5399e6', '#a8d5ff'],
    boat_item: ['#946231', '#d19b5e'],
    torch: ['#ff9c29', '#fff4a3'],
    ladder_item: ['#c4964f', '#f0ce82'],
    wood_floor_item: ['#a8894c', '#d1b06b'],
    stone_floor_item: ['#9ea5b0', '#dce2eb'],
    obsidian_floor_item: ['#4a2d6e', '#8c5ec7'],
    wood_wall_item: ['#7c5330', '#ad7949'],
    stone_wall_item: ['#7c828c', '#c2c8d1'],
    obsidian_wall_item: ['#3c225c', '#7c4eb5'],
    railing_item: ['#b88f4c', '#e6c17c'],
    bridge_item: ['#9c753d', '#c99f61'],
    door_item: ['#a36f38', '#d19a5e'],
    potion_health: ['#e02d44', '#ff99a8'],
    potion_speed: ['#3ab8f5', '#b0ebff'],
    potion_light: ['#f7e348', '#ffffff'],
    potion_lava: ['#f56b22', '#ffc76b'],
    potion_strength: ['#a942f5', '#eab8ff'],
    leather_armor: ['#945d36', '#c28355'],
    snake_armor: ['#39994e', '#7fe68d'],
    iron_armor: ['#bcc4cf', '#ffffff'],
    gold_armor: ['#f5cc38', '#fff5a3'],
    gem_armor: ['#be4af5', '#f3b3ff'],
    obsidian_armor: ['#45256b', '#9d6be0'],
    obsidian_heart: ['#9124d4', '#ff85e6'],
    air_totem: ['#5be7ff', '#fff29c'],
  }

  for (const [id, [main, hi]] of Object.entries(resColors)) {
    makeSimpleIcon(id, (ctx) => {
      if (id.startsWith('potion_')) {
        px(ctx, 6, 2, 4, 3, P.outline)
        px(ctx, 7, 3, 2, 2, '#d1a36b')
        px(ctx, 4, 5, 8, 9, P.outline)
        px(ctx, 5, 6, 6, 7, main)
        px(ctx, 6, 7, 2, 3, hi)
      } else if (id.endsWith('_armor')) {
        px(ctx, 3, 3, 10, 10, P.outline)
        px(ctx, 4, 4, 8, 8, main)
        px(ctx, 6, 4, 4, 2, P.outline)
        px(ctx, 5, 6, 2, 4, hi)
      } else if (id === 'ladder_item') {
        px(ctx, 3, 1, 3, 14, P.outline)
        px(ctx, 10, 1, 3, 14, P.outline)
        px(ctx, 4, 2, 1, 12, main)
        px(ctx, 11, 2, 1, 12, main)
        px(ctx, 4, 4, 8, 2, hi)
        px(ctx, 4, 8, 8, 2, hi)
        px(ctx, 4, 12, 8, 2, hi)
      } else {
        px(ctx, 3, 3, 10, 10, P.outline)
        px(ctx, 4, 4, 8, 8, main)
        px(ctx, 5, 5, 3, 3, hi)
      }
    })
  }

  return icons
}

export function getSpriteAtlas(): SpriteAtlas | null {
  if (typeof document === 'undefined') return null
  if (cachedAtlas) return cachedAtlas

  const tiles: Partial<Record<TileId, SpriteCanvas>> = {}
  const tileVariants: Partial<Record<TileId, SpriteCanvas[]>> = {}
  const VARIANT_TILES = new Set<TileId>([
    TileId.GRASS,
    TileId.SAND,
    TileId.WATER,
    TileId.DEEP_WATER,
    TileId.DIRT,
    TileId.ROCK,
    TileId.CAVE_FLOOR,
    TileId.WOOD_FLOOR,
  ])
  for (let id = 0; id <= TileId.TORCH_TILE; id++) {
    const tid = id as TileId
    const sp = createTileSprite(tid, 0)
    if (sp) tiles[tid] = sp
    if (VARIANT_TILES.has(tid)) {
      const arr: SpriteCanvas[] = []
      for (let v = 0; v < 4; v++) {
        const vs = createTileSprite(tid, v)
        if (vs) arr.push(vs)
      }
      if (arr.length > 0) tileVariants[tid] = arr
    }
  }

  const furnitureTypes: FurnitureType[] = [
    'workbench',
    'furnace',
    'oven',
    'anvil',
    'enchanter',
    'loom',
    'chest',
    'lantern',
    'bed',
    'turret',
    'spawner',
  ]
  const furniture: Partial<Record<FurnitureType, SpriteCanvas>> = {}
  for (const ft of furnitureTypes) {
    const sp = createFurnitureSprite(ft)
    if (sp) furniture[ft] = sp
  }

  const mobKinds: MobKind[] = [
    'zombie',
    'slime',
    'skeleton',
    'creeper',
    'snake',
    'knight',
    'sheep',
    'cow',
    'pig',
  ]
  const mobs: Record<string, SpriteCanvas> = {}
  for (const mk of mobKinds) {
    for (const f of [0, 1]) {
      const sp = createMobSprite(mk, f)
      if (sp) mobs[`${mk}_${f}`] = sp
    }
  }

  const bossKinds: BossKind[] = [
    'air_wizard',
    'obsidian_knight',
    'magma_wyrm',
    'frost_titan',
  ]
  const bosses: Partial<Record<BossKind, SpriteCanvas>> = {}
  for (const bk of bossKinds) {
    const sp = createBossSprite(bk)
    if (sp) bosses[bk] = sp
  }

  const items = createItemIcons()
  // Also reuse furniture sprites as item icons when placing furniture!
  for (const ft of furnitureTypes) {
    if (furniture[ft]) items[ft] = furniture[ft]!
  }

  const heroCache = new Map<string, SpriteCanvas>()

  cachedAtlas = {
    tiles,
    tileVariants,
    furniture,
    mobs,
    bosses,
    items,
    hud: createHudSprites(),
    getTileVariant(tile, tx, ty) {
      const vars = tileVariants[tile]
      if (vars && vars.length > 0) {
        const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0
        return vars[hash % vars.length]
      }
      return tiles[tile]
    },
    getHeroSprite(tunic, hair, dir, frame, armorColor) {
      const f = ((frame % 4) + 4) % 4
      const key = `${tunic}|${hair}|${dir}|${f}|${armorColor ?? ''}`
      let sp = heroCache.get(key)
      if (!sp) {
        sp = createHeroSprite(tunic, hair, dir, f, armorColor)
        heroCache.set(key, sp)
      }
      return sp
    },
  }
  return cachedAtlas
}
