import { PALETTE } from '../assets/palette'
import { getSpriteAtlas, type SpriteAtlas } from '../assets/sprites'
import type { GameEngine } from './engine'
import { getItemDef } from './items'
import {
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  PLANE_META,
  TileId,
  TILE_SIZE,
  WORLD_SIZE,
  type ActorState,
  type PlaneId,
  type RemotePeerSnapshot,
} from './types'
import { getTileLightRadius, isWaterTile } from './world'

const CHUNK_PX = CHUNK_SIZE * TILE_SIZE // 256px per cached chunk

const ARMOR_COLORS: Record<string, string> = {
  leather: '#945d36',
  snake: '#39994e',
  iron: '#cfd7e3',
  gold: '#f7d046',
  gem: '#d067ff',
  obsidian: '#6840a8',
}

function isRockLike(tile: TileId): boolean {
  return (
    tile === TileId.ROCK ||
    tile === TileId.HARD_ROCK ||
    tile === TileId.COAL_ORE ||
    tile === TileId.IRON_ORE ||
    tile === TileId.GOLD_ORE ||
    tile === TileId.LAPIS_ORE ||
    tile === TileId.GEM_ORE ||
    tile === TileId.OBSIDIAN_ORE ||
    tile === TileId.MYTHRIL_ORE ||
    tile === TileId.STARSTEEL_ORE
  )
}

function isGrassLike(tile: TileId): boolean {
  return (
    tile === TileId.GRASS ||
    tile === TileId.TREE_OAK ||
    tile === TileId.TREE_PINE ||
    tile === TileId.FLOWER ||
    tile === TileId.TORCH_TILE
  )
}

export interface RenderOptions {
  showCursor?: boolean
  hoverTile?: { tx: number; ty: number } | null
  tutorialBeacon?: { tx: number; ty: number; label: string } | null
}

interface CachedChunk {
  canvas: HTMLCanvasElement
  rev: number
}

/** What it takes to draw a person, whether they play here, elsewhere or are a bot. */
type BodyLook = Pick<
  RemotePeerSnapshot,
  | 'x'
  | 'y'
  | 'dir'
  | 'armor'
  | 'tunicColor'
  | 'hairColor'
  | 'walkFrame'
  | 'swinging'
  | 'hurt'
  | 'inBoat'
  | 'swimming'
  | 'carrying'
  | 'heldItem'
>

export class GameRenderer {
  private atlas: SpriteAtlas | null = null
  private itemIconCache = new Map<string, string>()
  private nameWidthCache = new Map<string, number>()

  // Ultra-fast 16x16 tile chunk canvas cache (reduces ~3,000 draw calls/frame to ~4!)
  private chunkCache = new Map<string, CachedChunk>()
  private chunkSeed = -1

  // Smooth offscreen lightmap canvas for crisp moonlit nights & glowing caves (zero blocky tiles!)
  private lightCanvas: HTMLCanvasElement | null = null
  private lightCtx: CanvasRenderingContext2D | null = null

  // Exact current camera transform for mouse-to-tile mapping
  private lastScale = 3
  private lastCamX = 0
  private lastCamY = 0

  // Cached minimap terrain buffer
  private minimapCacheCanvas: HTMLCanvasElement | null = null
  private minimapCacheKey = ''

  /** Converts client pointer coordinates to exact world tile coordinates using current camera. */
  screenToTile(
    clientX: number,
    clientY: number,
    canvas: HTMLCanvasElement,
  ): { tx: number; ty: number } {
    const rect = canvas.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const wx = px / this.lastScale + this.lastCamX
    const wy = py / this.lastScale + this.lastCamY
    return {
      tx: Math.floor(wx / TILE_SIZE),
      ty: Math.floor(wy / TILE_SIZE),
    }
  }

  private getOrBakeChunk(
    engine: GameEngine,
    plane: PlaneId,
    cx: number,
    cy: number,
  ): HTMLCanvasElement | null {
    if (!this.atlas || typeof document === 'undefined') return null
    if (this.chunkSeed !== engine.world.seed) {
      this.chunkCache.clear()
      this.chunkSeed = engine.world.seed
    }

    const key = `${plane}:${cx}:${cy}`
    const rev = engine.world.getChunkRevision(plane, cx, cy)
    const existing = this.chunkCache.get(key)
    if (existing && existing.rev === rev) {
      return existing.canvas
    }

    const canvas = existing?.canvas ?? document.createElement('canvas')
    if (canvas.width !== CHUNK_PX || canvas.height !== CHUNK_PX) {
      canvas.width = CHUNK_PX
      canvas.height = CHUNK_PX
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, CHUNK_PX, CHUNK_PX)

    const startTx = cx * CHUNK_SIZE
    const startTy = cy * CHUNK_SIZE

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const ty = startTy + ly
      const sy = ly * TILE_SIZE
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tx = startTx + lx
        const sx = lx * TILE_SIZE
        const tile = engine.world.getTile(plane, tx, ty)
        if (tile === TileId.VOID) continue

        // Altitude drop-shadow rim under elevated decks / sky clouds
        if (plane >= 1 && engine.world.getTile(plane, tx, ty + 1) === TileId.VOID) {
          ctx.fillStyle = 'rgba(10, 14, 22, 0.5)'
          ctx.fillRect(sx, sy + TILE_SIZE, TILE_SIZE, 4)
        }

        // Transparent torches blend right onto the plane's natural ground!
        if (tile === TileId.TORCH_TILE) {
          const baseTile =
            plane === 0
              ? TileId.GRASS
              : plane === 1
                ? TileId.WOOD_FLOOR
                : plane >= 2
                  ? TileId.CLOUD
                  : plane === -4
                    ? TileId.DUNGEON_FLOOR
                    : plane === -5
                      ? TileId.ABYSS_FLOOR
                      : TileId.CAVE_FLOOR
          const baseSp = this.atlas.getTileVariant(baseTile, tx, ty)
          if (baseSp) ctx.drawImage(baseSp, sx, sy)
        }

        const sp = this.atlas.getTileVariant(tile, tx, ty)
        if (sp) ctx.drawImage(sp, sx, sy)

        // Authentic Minicraft+ organic rounded auto-borders baked once per chunk!
        this.drawOrganicBorders(ctx, engine, plane, tx, ty, tile, sx, sy)
      }
    }

    this.chunkCache.set(key, { canvas, rev })
    return canvas
  }

  render(
    canvas: HTMLCanvasElement,
    engine: GameEngine,
    optsOrShowCursor: boolean | RenderOptions = true,
  ): void {
    const opts: RenderOptions =
      typeof optsOrShowCursor === 'boolean'
        ? { showCursor: optsOrShowCursor }
        : optsOrShowCursor
    const showCursor = opts.showCursor ?? true

    const ctx = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d')
    if (!ctx) return
    if (!this.atlas) this.atlas = getSpriteAtlas()
    if (!this.atlas) return

    const w = canvas.width
    const h = canvas.height
    ctx.imageSmoothingEnabled = false

    // Crisp integer pixel scale (3x on desktop, 2x on compact screens)
    const scale = w >= 900 ? 3 : 2
    const viewW = w / scale
    const viewH = h / scale
    const plane = engine.player.plane

    const rawCamX = Math.max(
      0,
      Math.min(WORLD_SIZE * TILE_SIZE - viewW, engine.player.x - viewW / 2),
    )
    const rawCamY = Math.max(
      0,
      Math.min(WORLD_SIZE * TILE_SIZE - viewH, engine.player.y - viewH / 2),
    )

    const shakeX =
      engine.screenShake > 0
        ? (Math.sin(engine.timeSec * 85) * engine.screenShake) / scale
        : 0
    const shakeY =
      engine.screenShake > 0
        ? (Math.cos(engine.timeSec * 97) * engine.screenShake) / scale
        : 0

    // Align camera to exact physical screen pixel grid -> zero tile cracks & 1px smooth glide!
    const camX = Math.round((rawCamX + shakeX) * scale) / scale
    const camY = Math.round((rawCamY + shakeY) * scale) / scale
    this.lastScale = scale
    this.lastCamX = camX
    this.lastCamY = camY

    // Sky / Abyss background fill
    ctx.fillStyle =
      plane >= 2
        ? '#3f7ed6'
        : plane === 1
          ? '#1a2b34'
          : plane <= -4
            ? '#12081a'
            : '#141820'
    ctx.fillRect(0, 0, w, h)

    ctx.save()
    ctx.scale(scale, scale)

    const minTx = Math.max(0, Math.floor(camX / TILE_SIZE) - 1)
    const maxTx = Math.min(WORLD_SIZE - 1, Math.ceil((camX + viewW) / TILE_SIZE) + 1)
    const minTy = Math.max(0, Math.floor(camY / TILE_SIZE) - 1)
    const maxTy = Math.min(WORLD_SIZE - 1, Math.ceil((camY + viewH) / TILE_SIZE) + 1)

    const minCx = Math.max(0, Math.floor(minTx / CHUNK_SIZE))
    const maxCx = Math.min(CHUNKS_PER_AXIS - 1, Math.floor(maxTx / CHUNK_SIZE))
    const minCy = Math.max(0, Math.floor(minTy / CHUNK_SIZE))
    const maxCy = Math.min(CHUNKS_PER_AXIS - 1, Math.floor(maxTy / CHUNK_SIZE))

    // 1. VERTICAL PARALLAX PEEK: On Plane +1/+2/+3, draw cached chunks of plane below through VOID!
    if (PLANE_META[plane].hasVoidPeek && plane > 0) {
      const below = (plane - 1) as PlaneId
      const parallaxOffset = 4
      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const ch = this.getOrBakeChunk(engine, below, cx, cy)
          if (ch) {
            ctx.drawImage(ch, cx * CHUNK_PX - camX, cy * CHUNK_PX - camY + parallaxOffset)
          }
        }
      }
      ctx.fillStyle = plane === 1 ? 'rgba(12, 22, 34, 0.42)' : 'rgba(56, 118, 204, 0.48)'
      ctx.fillRect(0, 0, viewW + 2, viewH + 2)

      // Show mobs & bots walking below so you can snipe them from Roof +1!
      ctx.save()
      ctx.globalAlpha = 0.65
      for (const m of engine.mobs) {
        if (m.plane !== below) continue
        if (engine.world.getTile(plane, Math.floor(m.x / 16), Math.floor(m.y / 16)) !== TileId.VOID) continue
        const sp = this.atlas.mobs[`${m.kind}_${m.animFrame % 2}`]
        if (sp) ctx.drawImage(sp, m.x - 8 - camX, m.y - 8 - camY + parallaxOffset)
      }
      for (const bot of engine.bots) {
        if (!bot.alive || bot.plane !== below) continue
        if (engine.world.getTile(plane, Math.floor(bot.x / 16), Math.floor(bot.y / 16)) !== TileId.VOID) continue
        const sp = this.atlas.getHeroSprite(bot.tunicColor, bot.hairColor, bot.dir, bot.walkFrame, null)
        ctx.drawImage(sp, bot.x - 8 - camX, bot.y - 8 - camY + parallaxOffset)
      }
      ctx.restore()
    }

    // 2. CURRENT PLANE CACHED CHUNKS (just ~4-6 drawImage calls for the whole screen!)
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const ch = this.getOrBakeChunk(engine, plane, cx, cy)
        if (ch) {
          ctx.drawImage(ch, cx * CHUNK_PX - camX, cy * CHUNK_PX - camY)
        }
      }
    }

    // Subtle animated ripples on visible water/lava + mining progress bars only where damaged
    const animTick = Math.floor(engine.timeSec * 2.5) % 2
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = engine.world.getTile(plane, tx, ty)
        if (tile === TileId.WATER || tile === TileId.DEEP_WATER) {
          if (((tx * 3 + ty * 5 + animTick) & 3) === 0) {
            ctx.fillStyle = PALETTE.waterWave
            ctx.fillRect(tx * TILE_SIZE - camX + 4 + animTick, ty * TILE_SIZE - camY + 6, 4, 1)
          }
        } else if (tile === TileId.LAVA) {
          if (((tx + ty + animTick) & 1) === 0) {
            ctx.fillStyle = PALETTE.lavaBright
            ctx.fillRect(tx * TILE_SIZE - camX + 3 + animTick * 2, ty * TILE_SIZE - camY + 7, 5, 2)
          }
        }
        const dmgRatio = engine.world.getTileDamageRatio(plane, tx, ty)
        if (dmgRatio > 0) {
          this.drawBlockCracks(ctx, tx * TILE_SIZE - camX, ty * TILE_SIZE - camY, dmgRatio)
        }
      }
    }

    // 3. SUBTLE PLACEMENT GHOST (ONLY when hovering mouse while holding a placeable block/furniture — NO distracting box when walking!)
    if (showCursor && engine.player.alive && opts.hoverTile) {
      const dist = Math.hypot(
        opts.hoverTile.tx * 16 + 8 - engine.player.x,
        opts.hoverTile.ty * 16 + 8 - engine.player.y,
      )
      if (dist <= 46) {
        const preview = engine.getPlacementPreviewAt(opts.hoverTile.tx, opts.hoverTile.ty)
        if (preview.placeable) {
          const fx = opts.hoverTile.tx * TILE_SIZE - camX
          const fy = opts.hoverTile.ty * TILE_SIZE - camY
          ctx.save()
          ctx.globalAlpha = preview.valid ? 0.58 : 0.34
          if (preview.kind === 'tile' && preview.tileId !== undefined) {
            const sp = this.atlas.tiles[preview.tileId]
            if (sp) ctx.drawImage(sp, fx, fy)
          } else if (preview.kind === 'furniture' && preview.furnitureType) {
            const sp = this.atlas.furniture[preview.furnitureType]
            if (sp) ctx.drawImage(sp, fx, fy)
          } else if (preview.kind === 'boat') {
            ctx.drawImage(this.atlas.hud.boat, fx, fy + 4)
          } else if (preview.kind === 'wheat') {
            const sp = this.atlas.tiles[TileId.WHEAT_1]
            if (sp) ctx.drawImage(sp, fx, fy)
          }
          ctx.fillStyle = preview.valid
            ? 'rgba(130, 212, 88, 0.24)'
            : 'rgba(232, 78, 78, 0.28)'
          ctx.fillRect(fx, fy, TILE_SIZE, TILE_SIZE)
          ctx.restore()
        }
      }
    }

    // 4. FURNITURE STATIONS
    for (const furn of engine.world.furniture) {
      if (furn.plane !== plane) continue
      if (furn.tx < minTx || furn.tx > maxTx || furn.ty < minTy || furn.ty > maxTy) continue
      const sx = furn.tx * TILE_SIZE - camX
      const sy = furn.ty * TILE_SIZE - camY
      ctx.fillStyle = 'rgba(10, 12, 18, 0.32)'
      ctx.fillRect(sx + 2, sy + 13, 12, 3)
      const sp = this.atlas.furniture[furn.type]
      if (sp) ctx.drawImage(sp, sx, sy)
    }

    // 5. DROPPED ITEMS (bobbing pixel icons!)
    for (const drop of engine.drops) {
      if (drop.plane !== plane) continue
      const bob = Math.sin(engine.timeSec * 5 + drop.x) * 1.4
      const sx = drop.x - 5 - camX
      const sy = drop.y - 5 - camY + bob
      ctx.fillStyle = 'rgba(0,0,0,0.34)'
      ctx.fillRect(sx + 2, drop.y + 4 - camY, 6, 2)
      const icon = this.atlas.items[drop.itemId]
      if (icon) {
        ctx.drawImage(icon, sx, sy, 10, 10)
      } else {
        ctx.fillStyle = '#f2e880'
        ctx.fillRect(sx + 2, sy + 2, 6, 6)
      }
    }

    // 6. MOBS
    for (const mob of engine.mobs) {
      if (mob.plane !== plane) continue
      const sx = mob.x - 8 - camX
      const sy = mob.y - 8 - camY
      if (sx < -24 || sy < -24 || sx > viewW + 24 || sy > viewH + 24) continue
      ctx.fillStyle = 'rgba(10, 12, 18, 0.36)'
      ctx.fillRect(sx + 3, sy + 13, 10, 3)
      const sp = this.atlas.mobs[`${mob.kind}_${mob.animFrame % 2}`]
      if (sp) {
        ctx.drawImage(sp, sx, sy)
        if (mob.hurtTimer > 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'
          ctx.fillRect(sx + 2, sy + 2, 12, 12)
        }
      }
      if (mob.hp < mob.maxHp) {
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 1, sy - 4, 14, 3)
        ctx.fillStyle = PALETTE.heartRed
        ctx.fillRect(sx + 2, sy - 3, Math.max(1, Math.round((mob.hp / mob.maxHp) * 12)), 1)
      }
    }

    // 7. BOSSES
    for (const boss of engine.bosses) {
      if (boss.defeated || boss.plane !== plane) continue
      for (let i = boss.segments.length - 1; i >= 0; i--) {
        const seg = boss.segments[i]
        const ssx = seg.x - 8 - camX
        const ssy = seg.y - 8 - camY
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(ssx, ssy, 16, 16)
        ctx.fillStyle = i % 2 === 0 ? '#cf3519' : '#f06a22'
        ctx.fillRect(ssx + 2, ssy + 2, 12, 12)
        ctx.fillStyle = '#ffb738'
        ctx.fillRect(ssx + 5, ssy + 5, 6, 6)
      }
      const bx = boss.x - 16 - camX
      const by = boss.y - 16 - camY
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.fillRect(bx + 4, by + 28, 24, 5)
      const sp = this.atlas.bosses[boss.kind]
      if (sp) ctx.drawImage(sp, bx, by)
      if (boss.hurtTimer > 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
        ctx.fillRect(bx + 4, by + 4, 24, 24)
      }
    }

    // 8. PLAYERS (Bots + Local Hero + Remote Peers)
    for (const bot of engine.bots) {
      if (!bot.alive || bot.plane !== plane) continue
      this.drawActor(ctx, bot, camX, camY, engine.timeSec)
    }
    if (engine.player.alive && engine.player.plane === plane) {
      this.drawActor(ctx, engine.player, camX, camY, engine.timeSec)
    }
    for (const peer of engine.remotePeers.values()) {
      if (peer.plane !== plane || !peer.alive) continue
      this.drawBody(ctx, peer, camX, camY, engine.timeSec)
      const name = peer.displayName || peer.handle
      const color = peer.away ? '#8b98a5' : '#7ce8ff'
      this.drawNameTag(ctx, `${name}  ${peer.level || 1}`, peer.x - camX, peer.y - 12 - camY, color)
    }

    // 9. CRISP WHITE MINICRAFT SLASH ARCS
    for (const slash of engine.slashes) {
      if (slash.plane !== plane) continue
      const sx = slash.x - camX
      const sy = slash.y - camY
      ctx.fillStyle = PALETTE.outline
      if (slash.dir === 'left' || slash.dir === 'right') {
        const flip = slash.dir === 'right' ? 1 : -1
        ctx.fillRect(sx - 2, sy - 7, 5, 14)
        ctx.fillStyle = slash.color
        ctx.fillRect(sx - 1, sy - 6, 3, 12)
        ctx.fillRect(sx + flip * 2, sy - 4, 2, 8)
        ctx.fillRect(sx + flip * 3, sy - 2, 2, 4)
      } else {
        const flip = slash.dir === 'down' ? 1 : -1
        ctx.fillRect(sx - 7, sy - 2, 14, 5)
        ctx.fillStyle = slash.color
        ctx.fillRect(sx - 6, sy - 1, 12, 3)
        ctx.fillRect(sx - 4, sy + flip * 2, 8, 2)
        ctx.fillRect(sx - 2, sy + flip * 3, 4, 2)
      }
    }

    // 10. PROJECTILES
    for (const proj of engine.projectiles) {
      if (proj.plane !== plane && proj.targetPlane !== plane) continue
      const sx = proj.x - camX
      const sy = proj.y - camY
      ctx.fillStyle = PALETTE.outline
      ctx.fillRect(sx - 3, sy - 3, 6, 6)
      ctx.fillStyle = proj.color
      ctx.fillRect(sx - 2, sy - 2, 4, 4)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(sx - 1, sy - 1, 2, 2)
    }

    // 11. PARTICLES & DAMAGE NUMBERS
    for (const part of engine.particles) {
      if (part.plane !== plane) continue
      const sx = part.x - camX
      const sy = part.y - camY
      if (part.text) {
        ctx.font = 'bold 7px monospace'
        ctx.textAlign = 'center'
        ctx.fillStyle = PALETTE.outline
        ctx.fillText(part.text, sx + 1, sy + 1)
        ctx.fillStyle = part.color
        ctx.fillText(part.text, sx, sy)
      } else {
        ctx.fillStyle = part.color
        ctx.fillRect(sx, sy, part.size, part.size)
      }
    }

    // 12. SMOOTH ATMOSPHERIC NIGHT & CAVE LIGHTING (zero blocky tiles, warm radial pools!)
    this.renderSmoothLighting(ctx, engine, plane, minTx, maxTx, minTy, maxTy, camX, camY, viewW, viewH)

    // 13. TUTORIAL OBJECTIVE ARROWS (both orbiting compass arrow around player + target arrow, frameless!)
    if (showCursor && opts.tutorialBeacon) {
      const b = opts.tutorialBeacon
      const targetWorldX = b.tx * TILE_SIZE + 8
      const targetWorldY = b.ty * TILE_SIZE + 8
      const bx = targetWorldX - camX
      const bob = Math.sin(engine.timeSec * 5.4) * 2.4
      const by = b.ty * TILE_SIZE - 5 - camY + bob

      // Orbiting directional objective arrow around the hero when target is > 2 tiles away
      if (engine.player.alive) {
        const dx = targetWorldX - engine.player.x
        const dy = targetWorldY - engine.player.y
        const dist = Math.hypot(dx, dy)
        if (dist > 28) {
          const ang = Math.atan2(dy, dx)
          const orbitR = 23 + Math.sin(engine.timeSec * 6) * 2
          const pxScreen = engine.player.x - camX + Math.cos(ang) * orbitR
          const pyScreen = engine.player.y - camY + Math.sin(ang) * orbitR
          ctx.save()
          ctx.translate(pxScreen, pyScreen)
          ctx.rotate(ang)
          // Bold black-outlined golden Minecraft directional chevron arrow
          ctx.fillStyle = '#0f1112'
          ctx.beginPath()
          ctx.moveTo(7, 0)
          ctx.lineTo(-4, -5.5)
          ctx.lineTo(-2, 0)
          ctx.lineTo(-4, 5.5)
          ctx.closePath()
          ctx.fill()
          ctx.fillStyle = '#ffe156'
          ctx.beginPath()
          ctx.moveTo(5, 0)
          ctx.lineTo(-2.6, -3.6)
          ctx.lineTo(-1, 0)
          ctx.lineTo(-2.6, 3.6)
          ctx.closePath()
          ctx.fill()
          ctx.restore()
        }
      }

      // Bold pulsing downward pixel objective arrow right over the target tile
      ctx.fillStyle = '#111412'
      ctx.fillRect(bx - 4, by - 6, 8, 5)
      ctx.fillRect(bx - 3, by - 1, 6, 2)
      ctx.fillRect(bx - 2, by + 1, 4, 2)
      ctx.fillRect(bx - 1, by + 3, 2, 1)
      ctx.fillStyle = '#ffe156'
      ctx.fillRect(bx - 3, by - 5, 6, 4)
      ctx.fillRect(bx - 2, by - 1, 4, 2)
      ctx.fillRect(bx - 1, by + 1, 2, 2)
      ctx.fillStyle = '#fff9c4'
      ctx.fillRect(bx - 2, by - 4, 4, 1)

      // Frameless Minecraft outlined text (zero card background!)
      this.drawOutlinedLabel(ctx, b.label, bx, by - 8, '#ffe76b')
    }

    if (showCursor && engine.player.alive) {
      const hint = engine.getNearbyInteractHint(opts.hoverTile)
      if (hint && hint.label !== '[E] Trade') {
        const hx = hint.tx * TILE_SIZE + 8 - camX
        const hy = hint.ty * TILE_SIZE - 5 - camY
        this.drawOutlinedLabel(ctx, hint.label, hx, hy, '#ffffff')
      }
    }

    ctx.restore()
  }

  private drawActor(
    ctx: CanvasRenderingContext2D,
    actor: ActorState,
    camX: number,
    camY: number,
    timeSec = 0,
  ): void {
    if (!this.atlas) return
    const held = actor.inventory[actor.hotbarIndex]
    const swinging = actor.swingTimer > 0
    this.drawBody(
      ctx,
      {
        ...actor,
        hurt: actor.hurtTimer > 0.35,
        swinging,
        carrying: actor.carryingFurniture?.type ?? null,
        heldItem: held && (!actor.isBot || swinging) ? held.id : null,
      },
      camX,
      camY,
      timeSec,
    )

    if (actor.isBot) {
      const label = actor.botRole === 'trader' ? `${actor.handle} [E] Trade` : actor.handle
      const color =
        actor.botRole === 'trader'
          ? '#8dd158'
          : actor.botRole === 'raider'
            ? '#ffd478'
            : '#e6eef8'
      this.drawNameTag(ctx, label, actor.x - camX, actor.y - 12 - camY, color)
    }
  }

  private drawBody(
    ctx: CanvasRenderingContext2D,
    body: BodyLook,
    camX: number,
    camY: number,
    timeSec: number,
  ): void {
    if (!this.atlas) return
    const sx = body.x - 8 - camX
    const sy = body.y - 8 - camY

    const sp = this.atlas.getHeroSprite(
      body.tunicColor,
      body.hairColor,
      body.dir,
      body.walkFrame,
      body.armor ? ARMOR_COLORS[body.armor] : null,
    )

    if (body.swimming && !body.inBoat) {
      // Authentic waist-deep Minecraft swimming animation with rippling water halo!
      const bob = Math.sin(timeSec * 6.5 + body.x * 0.1) * 0.9
      const rippleW = 12 + Math.round(Math.sin(timeSec * 5.2) * 1.5)
      ctx.fillStyle = 'rgba(20, 74, 140, 0.48)'
      ctx.fillRect(sx + 8 - Math.floor(rippleW / 2), sy + 10, rippleW, 4)
      // Draw upper body (head + torso) above the waterline
      ctx.drawImage(sp, 0, 0, 16, 10, sx, sy + 2 + bob, 16, 10)
      // Crisp white & sky-blue water crest across waist
      ctx.fillStyle = '#6ec8ff'
      ctx.fillRect(sx + 2, sy + 11, 12, 2)
      ctx.fillStyle = '#e6f8ff'
      const waveShift = Math.floor(timeSec * 4) % 2
      ctx.fillRect(sx + 3 + waveShift, sy + 11, 4, 1)
      ctx.fillRect(sx + 9 - waveShift, sy + 11, 4, 1)
    } else {
      ctx.fillStyle = 'rgba(10, 12, 18, 0.34)'
      ctx.fillRect(sx + 3, sy + 13, 10, 3)

      if (body.inBoat) {
        ctx.drawImage(this.atlas.hud.boat, sx, sy + 8)
      }

      ctx.drawImage(sp, sx, sy)
    }

    if (body.hurt) {
      ctx.fillStyle = 'rgba(255, 80, 80, 0.55)'
      ctx.fillRect(sx + 2, sy + 2, 12, 12)
    }

    if (body.carrying) {
      const furniture = this.atlas.furniture[body.carrying]
      if (furniture) ctx.drawImage(furniture, sx, sy - 13)
    } else if (body.heldItem) {
      const icon = this.atlas.items[body.heldItem]
      const alwaysShown = body.heldItem === 'lantern' || body.heldItem === 'torch'
      if (icon && (alwaysShown || body.swinging)) {
        const ox = body.dir === 'left' ? -3 : body.dir === 'right' ? 11 : 10
        const oy = body.swinging ? 1 : 4
        ctx.drawImage(icon, sx + ox, sy + oy, 8, 8)
      }
    }
  }

  private drawOutlinedLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    cx: number,
    y: number,
    color: string,
  ): void {
    ctx.font = 'bold 6.5px monospace'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#0e1012'
    ctx.fillText(text, cx - 1, y)
    ctx.fillText(text, cx + 1, y)
    ctx.fillText(text, cx, y - 1)
    ctx.fillText(text, cx, y + 1)
    ctx.fillText(text, cx + 1, y + 1)
    ctx.fillStyle = color
    ctx.fillText(text, cx, y)
  }

  private drawNameTag(
    ctx: CanvasRenderingContext2D,
    text: string,
    cx: number,
    y: number,
    color: string,
  ): void {
    ctx.font = 'bold 6px monospace'
    ctx.textAlign = 'center'
    let tw = this.nameWidthCache.get(text)
    if (tw === undefined) {
      tw = Math.ceil(ctx.measureText(text).width) + 4
      this.nameWidthCache.set(text, tw)
    }
    ctx.fillStyle = 'rgba(18, 20, 24, 0.8)'
    ctx.fillRect(cx - tw / 2, y - 6, tw, 8)
    ctx.fillStyle = color
    ctx.fillText(text, cx, y)
  }

  /**
   * Authentic Minicraft+ Revived organic rounded auto-borders (baked into chunk canvases!):
   * - Curved white-rimmed rock plateaus with deep charcoal cliff drops (matching minicraft-gameplay.jpg)
   * - Rounded stepped grass-to-water brown shoreline cliffs (matching minicraft-plus-banner.png)
   * - Curved grass-to-sand borders and soft wet-sand lake beaches
   */
  private drawOrganicBorders(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    plane: PlaneId,
    tx: number,
    ty: number,
    tile: TileId,
    sx: number,
    sy: number,
  ): void {
    const w = engine.world
    const n = w.getTile(plane, tx, ty - 1)
    const s = w.getTile(plane, tx, ty + 1)
    const e = w.getTile(plane, tx + 1, ty)
    const we = w.getTile(plane, tx - 1, ty)

    // 1. ICONIC MINICRAFT ROCK PLATEAUS (rounded outer corners + white bevel rim + charcoal drop face!)
    if (isRockLike(tile)) {
      const rN = isRockLike(n)
      const rS = isRockLike(s)
      const rW = isRockLike(we)
      const rE = isRockLike(e)
      const underCol = plane === 0 ? PALETTE.grassBase : plane <= -4 ? PALETTE.dungeonFloor : PALETTE.caveFloor

      if (!rN) {
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx, sy, 16, 1)
        ctx.fillStyle = PALETTE.rockWhite
        ctx.fillRect(sx, sy + 1, 16, 2)
      }
      if (!rS) {
        ctx.fillStyle = PALETTE.rockCliff
        ctx.fillRect(sx, sy + 11, 16, 4)
        ctx.fillStyle = '#50545e'
        ctx.fillRect(sx, sy + 11, 16, 1)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx, sy + 15, 16, 1)
      }
      if (!rW) {
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx, sy, 1, 16)
        ctx.fillStyle = PALETTE.rockWhite
        ctx.fillRect(sx + 1, sy + 1, 1, rS ? 14 : 10)
      }
      if (!rE) {
        ctx.fillStyle = PALETTE.rockCliff
        ctx.fillRect(sx + 13, sy, 2, 16)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 15, sy, 1, 16)
      }
      // Round off sharp 90-degree outer rock plateau corners!
      if (!rN && !rW) {
        ctx.fillStyle = underCol
        ctx.fillRect(sx, sy, 2, 2)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 2, sy + 1, 1, 1)
        ctx.fillRect(sx + 1, sy + 2, 1, 1)
      }
      if (!rN && !rE) {
        ctx.fillStyle = underCol
        ctx.fillRect(sx + 14, sy, 2, 2)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 13, sy + 1, 1, 1)
        ctx.fillRect(sx + 14, sy + 2, 1, 1)
      }
      if (!rS && !rW) {
        ctx.fillStyle = underCol
        ctx.fillRect(sx, sy + 14, 2, 2)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 1, sy + 13, 1, 1)
        ctx.fillRect(sx + 2, sy + 14, 1, 1)
      }
      if (!rS && !rE) {
        ctx.fillStyle = underCol
        ctx.fillRect(sx + 14, sy + 14, 2, 2)
        ctx.fillStyle = PALETTE.outline
        ctx.fillRect(sx + 14, sy + 13, 1, 1)
        ctx.fillRect(sx + 13, sy + 14, 1, 1)
      }
      return
    }

    // 2. GRASS-TO-WATER & GRASS-TO-SAND STEPPED ORGANIC SHORELINES (matching minicraft-plus-banner.png!)
    if (isGrassLike(tile)) {
      const wN = isWaterTile(n)
      const wS = isWaterTile(s)
      const wW = isWaterTile(we)
      const wE = isWaterTile(e)

      if (wS) {
        ctx.fillStyle = '#3b7f3c'
        ctx.fillRect(sx, sy + 11, 16, 1)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx, sy + 12, 16, 3)
        ctx.fillStyle = PALETTE.shoreDark
        ctx.fillRect(sx, sy + 15, 16, 1)
      }
      if (wN) {
        ctx.fillStyle = PALETTE.shoreDark
        ctx.fillRect(sx, sy, 16, 1)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx, sy + 1, 16, 2)
      }
      if (wW) {
        ctx.fillStyle = PALETTE.shoreDark
        ctx.fillRect(sx, sy, 1, 16)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 1, sy, 2, 16)
      }
      if (wE) {
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 13, sy, 2, 16)
        ctx.fillStyle = PALETTE.shoreDark
        ctx.fillRect(sx + 15, sy, 1, 16)
      }
      // Organic rounded shoreline corners when water wraps two sides
      if (wN && wW) {
        ctx.fillStyle = PALETTE.waterBase
        ctx.fillRect(sx, sy, 3, 3)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 2, sy + 2, 2, 2)
      }
      if (wN && wE) {
        ctx.fillStyle = PALETTE.waterBase
        ctx.fillRect(sx + 13, sy, 3, 3)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 12, sy + 2, 2, 2)
      }
      if (wS && wW) {
        ctx.fillStyle = PALETTE.waterBase
        ctx.fillRect(sx, sy + 13, 3, 3)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 2, sy + 12, 2, 2)
      }
      if (wS && wE) {
        ctx.fillStyle = PALETTE.waterBase
        ctx.fillRect(sx + 13, sy + 13, 3, 3)
        ctx.fillStyle = PALETTE.shoreBrown
        ctx.fillRect(sx + 12, sy + 12, 2, 2)
      }

      // Grass-to-Sand warm earthy border (matching banner right edge!)
      const sN = n === TileId.SAND
      const sS = s === TileId.SAND
      const sW = we === TileId.SAND
      const sE = e === TileId.SAND
      if (sS) {
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx, sy + 13, 16, 2)
        ctx.fillStyle = '#c9b775'
        ctx.fillRect(sx, sy + 15, 16, 1)
      }
      if (sN) {
        ctx.fillStyle = '#c9b775'
        ctx.fillRect(sx, sy, 16, 1)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx, sy + 1, 16, 2)
      }
      if (sW) {
        ctx.fillStyle = '#c9b775'
        ctx.fillRect(sx, sy, 1, 16)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 1, sy, 2, 16)
      }
      if (sE) {
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 13, sy, 2, 16)
        ctx.fillStyle = '#c9b775'
        ctx.fillRect(sx + 15, sy, 1, 16)
      }
      if (sN && sW) {
        ctx.fillStyle = PALETTE.sandBase
        ctx.fillRect(sx, sy, 3, 3)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 2, sy + 2, 2, 2)
      }
      if (sN && sE) {
        ctx.fillStyle = PALETTE.sandBase
        ctx.fillRect(sx + 13, sy, 3, 3)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 12, sy + 2, 2, 2)
      }
      if (sS && sW) {
        ctx.fillStyle = PALETTE.sandBase
        ctx.fillRect(sx, sy + 13, 3, 3)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 2, sy + 12, 2, 2)
      }
      if (sS && sE) {
        ctx.fillStyle = PALETTE.sandBase
        ctx.fillRect(sx + 13, sy + 13, 3, 3)
        ctx.fillStyle = '#7d6759'
        ctx.fillRect(sx + 12, sy + 12, 2, 2)
      }

      // Grass-to-Dirt soft organic grass overhang tufts!
      if (s === TileId.DIRT) {
        ctx.fillStyle = '#3d7d3d'
        ctx.fillRect(sx, sy + 14, 16, 2)
        ctx.fillStyle = '#6b492c'
        ctx.fillRect(sx + 2, sy + 15, 3, 1)
        ctx.fillRect(sx + 10, sy + 15, 4, 1)
      }
      if (n === TileId.DIRT) {
        ctx.fillStyle = '#6b492c'
        ctx.fillRect(sx, sy, 16, 1)
        ctx.fillStyle = '#3d7d3d'
        ctx.fillRect(sx + 1, sy + 1, 5, 1)
        ctx.fillRect(sx + 9, sy + 1, 5, 1)
      }
      if (we === TileId.DIRT) {
        ctx.fillStyle = '#6b492c'
        ctx.fillRect(sx, sy, 1, 16)
        ctx.fillStyle = '#3d7d3d'
        ctx.fillRect(sx + 1, sy + 2, 1, 5)
        ctx.fillRect(sx + 1, sy + 10, 1, 4)
      }
      if (e === TileId.DIRT) {
        ctx.fillStyle = '#3d7d3d'
        ctx.fillRect(sx + 14, sy + 2, 1, 5)
        ctx.fillRect(sx + 14, sy + 9, 1, 5)
        ctx.fillStyle = '#6b492c'
        ctx.fillRect(sx + 15, sy, 1, 16)
      }
      return
    }

    // 3. SAND-TO-WATER SOFT BEACH SHORELINE
    if (tile === TileId.SAND) {
      if (isWaterTile(s)) {
        ctx.fillStyle = '#c9ba57'
        ctx.fillRect(sx, sy + 13, 16, 2)
        ctx.fillStyle = '#7ab8ff'
        ctx.fillRect(sx, sy + 15, 16, 1)
      }
      if (isWaterTile(n)) {
        ctx.fillStyle = '#7ab8ff'
        ctx.fillRect(sx, sy, 16, 1)
        ctx.fillStyle = '#c9ba57'
        ctx.fillRect(sx, sy + 1, 16, 2)
      }
      if (isWaterTile(we)) {
        ctx.fillStyle = '#7ab8ff'
        ctx.fillRect(sx, sy, 1, 16)
        ctx.fillStyle = '#c9ba57'
        ctx.fillRect(sx + 1, sy, 2, 16)
      }
      if (isWaterTile(e)) {
        ctx.fillStyle = '#c9ba57'
        ctx.fillRect(sx + 13, sy, 2, 16)
        ctx.fillStyle = '#7ab8ff'
        ctx.fillRect(sx + 15, sy, 1, 16)
      }
    }
  }

  /** Authentic Minecraft-style 4-stage jagged pixel fracture cracks while mining/chopping! */
  private drawBlockCracks(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    ratio: number,
  ): void {
    const stage = ratio > 0.72 ? 4 : ratio > 0.48 ? 3 : ratio > 0.24 ? 2 : 1
    ctx.fillStyle = 'rgba(14, 14, 20, 0.78)'
    // Stage 1: center fracture
    ctx.fillRect(sx + 7, sy + 7, 2, 2)
    ctx.fillRect(sx + 6, sy + 6, 1, 1)
    ctx.fillRect(sx + 9, sy + 8, 1, 2)
    if (stage >= 2) {
      ctx.fillRect(sx + 5, sy + 5, 2, 1)
      ctx.fillRect(sx + 8, sy + 5, 1, 2)
      ctx.fillRect(sx + 6, sy + 9, 2, 1)
      ctx.fillRect(sx + 10, sy + 10, 2, 1)
    }
    if (stage >= 3) {
      ctx.fillRect(sx + 3, sy + 4, 2, 1)
      ctx.fillRect(sx + 10, sy + 3, 2, 2)
      ctx.fillRect(sx + 4, sy + 10, 2, 2)
      ctx.fillRect(sx + 11, sy + 11, 2, 2)
      ctx.fillRect(sx + 8, sy + 11, 1, 3)
    }
    if (stage >= 4) {
      ctx.fillRect(sx + 2, sy + 2, 2, 2)
      ctx.fillRect(sx + 12, sy + 2, 2, 2)
      ctx.fillRect(sx + 2, sy + 12, 2, 2)
      ctx.fillRect(sx + 12, sy + 13, 2, 1)
      ctx.fillRect(sx + 5, sy + 2, 1, 3)
      ctx.fillRect(sx + 12, sy + 7, 2, 1)
    }
  }

  /**
   * Smooth offscreen lightmap for crisp moonlit nights and rich atmospheric caves!
   * Eliminates blocky 16x16 darkness squares and muddy checkerboard degradation.
   */
  private renderSmoothLighting(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    plane: PlaneId,
    minTx: number,
    maxTx: number,
    minTy: number,
    maxTy: number,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
  ): void {
    // Warm golden-hour dusk wash on Surface/Sky
    if (plane >= 0 && engine.dayTime01 >= 0.54 && engine.dayTime01 < 0.68) {
      const sunsetAlpha =
        Math.sin(((engine.dayTime01 - 0.54) / 0.14) * Math.PI) * 0.16
      ctx.fillStyle = `rgba(255, 138, 64, ${sunsetAlpha.toFixed(3)})`
      ctx.fillRect(0, 0, viewW + 2, viewH + 2)
    }

    let darkness = PLANE_META[plane].baseDarkness
    if (plane >= 0) {
      // Rich crisp moonlit indigo night (capped at 0.46 so graphics stay sharp & readable!)
      const t = engine.dayTime01
      if (t >= 0.58 && t < 0.7) darkness = ((t - 0.58) / 0.12) * 0.46
      else if (t >= 0.7 && t < 0.9) darkness = 0.46
      else if (t >= 0.9) darkness = (1 - (t - 0.9) / 0.1) * 0.46
      else darkness = 0
      if (plane >= 2) darkness *= 0.4
    } else {
      // Caves stay atmospheric without becoming unreadable mud
      darkness = Math.min(0.86, darkness)
    }

    if (darkness <= 0.02 || typeof document === 'undefined') return

    const lw = Math.ceil(viewW) + 2
    const lh = Math.ceil(viewH) + 2
    if (!this.lightCanvas) {
      this.lightCanvas = document.createElement('canvas')
      this.lightCtx = this.lightCanvas.getContext('2d')
    }
    if (!this.lightCanvas || !this.lightCtx) return
    if (this.lightCanvas.width !== lw || this.lightCanvas.height !== lh) {
      this.lightCanvas.width = lw
      this.lightCanvas.height = lh
    }

    const lctx = this.lightCtx
    lctx.globalCompositeOperation = 'source-over'
    lctx.clearRect(0, 0, lw, lh)
    // Cool moonlit indigo on Surface, deep velvety slate underground
    lctx.fillStyle =
      plane >= 0
        ? `rgba(12, 20, 44, ${darkness.toFixed(3)})`
        : `rgba(7, 9, 18, ${darkness.toFixed(3)})`
    lctx.fillRect(0, 0, lw, lh)

    // Gather smooth continuous-coordinate light pools
    const lights: Array<{ sx: number; sy: number; r: number; warm: boolean }> = []
    for (const dl of engine.getDynamicLightsForPlane(plane)) {
      lights.push({
        sx: dl.tx * TILE_SIZE - camX,
        sy: dl.ty * TILE_SIZE - camY,
        r: dl.radius * TILE_SIZE * 1.15,
        warm: dl.radius >= 4,
      })
    }

    const scanMinX = Math.max(0, minTx - 6)
    const scanMaxX = Math.min(WORLD_SIZE - 1, maxTx + 6)
    const scanMinY = Math.max(0, minTy - 6)
    const scanMaxY = Math.min(WORLD_SIZE - 1, maxTy + 6)
    for (let ty = scanMinY; ty <= scanMaxY; ty++) {
      for (let tx = scanMinX; tx <= scanMaxX; tx++) {
        const rTiles = getTileLightRadius(engine.world.getTile(plane, tx, ty))
        if (rTiles > 0) {
          lights.push({
            sx: tx * TILE_SIZE + 8 - camX,
            sy: ty * TILE_SIZE + 8 - camY,
            r: rTiles * TILE_SIZE * 1.25,
            warm: true,
          })
        }
      }
    }
    for (const f of engine.world.furniture) {
      if (f.plane !== plane) continue
      if (f.tx < scanMinX || f.tx > scanMaxX || f.ty < scanMinY || f.ty > scanMaxY) continue
      const rTiles =
        f.type === 'lantern' ? 6.5 : f.type === 'turret' ? 3.8 : f.type === 'furnace' ? 3.4 : 0
      if (rTiles > 0) {
        lights.push({
          sx: f.tx * TILE_SIZE + 8 - camX,
          sy: f.ty * TILE_SIZE + 8 - camY,
          r: rTiles * TILE_SIZE * 1.2,
          warm: f.type !== 'turret',
        })
      }
    }

    // Punch crisp, smooth circular light pools out of the night/cave veil
    lctx.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i]
      const grad = lctx.createRadialGradient(l.sx, l.sy, l.r * 0.12, l.sx, l.sy, l.r)
      grad.addColorStop(0, 'rgba(0, 0, 0, 1)')
      grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.78)')
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      lctx.fillStyle = grad
      lctx.beginPath()
      lctx.arc(l.sx, l.sy, l.r, 0, Math.PI * 2)
      lctx.fill()
    }

    // Blit lightmap onto main canvas in 1 drawImage call
    ctx.drawImage(this.lightCanvas, 0, 0)

    // Subtle warm amber candlelight tint around torches, lanterns, and furnaces
    const warmStrength = Math.min(0.16, darkness * 0.28)
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i]
      if (!l.warm) continue
      const rad = l.r * 0.65
      const grad = ctx.createRadialGradient(l.sx, l.sy, 2, l.sx, l.sy, rad)
      grad.addColorStop(0, `rgba(255, 212, 118, ${warmStrength.toFixed(3)})`)
      grad.addColorStop(1, 'rgba(255, 190, 90, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(l.sx, l.sy, rad, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  renderMinimap(canvas: HTMLCanvasElement, engine: GameEngine): void {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false
    const size = canvas.width

    const plane = engine.player.plane
    const ptx = Math.floor(engine.player.x / 16)
    const pty = Math.floor(engine.player.y / 16)
    const span = 44

    const cacheKey = `${plane}:${ptx}:${pty}:${engine.world.revision}`
    if (!this.minimapCacheCanvas && typeof document !== 'undefined') {
      this.minimapCacheCanvas = document.createElement('canvas')
      this.minimapCacheCanvas.width = span
      this.minimapCacheCanvas.height = span
    }

    if (this.minimapCacheCanvas && this.minimapCacheKey !== cacheKey) {
      this.minimapCacheKey = cacheKey
      const mctx = this.minimapCacheCanvas.getContext('2d')
      if (mctx) {
        const img = mctx.createImageData(span, span)
        const buf = new Uint32Array(img.data.buffer)
        const half = span >> 1
        for (let oy = 0; oy < span; oy++) {
          const ty = pty - half + oy
          const rowOff = oy * span
          for (let ox = 0; ox < span; ox++) {
            const tx = ptx - half + ox
            buf[rowOff + ox] = engine.world.inBounds(tx, ty)
              ? minimapColorABGR(engine.world.getTile(plane, tx, ty))
              : 0xff221612
          }
        }
        mctx.putImageData(img, 0, 0)
      }
    }

    if (this.minimapCacheCanvas) {
      ctx.drawImage(this.minimapCacheCanvas, 0, 0, size, size)
    } else {
      ctx.fillStyle = '#121622'
      ctx.fillRect(0, 0, size, size)
    }

    const toMini = (wx: number, wy: number) => ({
      mx: ((wx / 16 - (ptx - span / 2)) / span) * size,
      my: ((wy / 16 - (pty - span / 2)) / span) * size,
    })

    ctx.fillStyle = '#7ce8ff'
    for (const bot of engine.bots) {
      if (!bot.alive || bot.plane !== plane) continue
      const { mx, my } = toMini(bot.x, bot.y)
      ctx.fillRect(Math.round(mx) - 1, Math.round(my) - 1, 3, 3)
    }
    ctx.fillStyle = '#ff4de8'
    for (const boss of engine.bosses) {
      if (boss.defeated || boss.plane !== plane) continue
      const { mx, my } = toMini(boss.x, boss.y)
      ctx.fillRect(Math.round(mx) - 2, Math.round(my) - 2, 5, 5)
    }
    ctx.fillStyle = '#16161c'
    ctx.fillRect(Math.round(size / 2) - 3, Math.round(size / 2) - 3, 6, 6)
    ctx.fillStyle = '#f7df38'
    ctx.fillRect(Math.round(size / 2) - 2, Math.round(size / 2) - 2, 4, 4)
  }

  getItemIconDataUrl(itemId: string): string {
    const cached = this.itemIconCache.get(itemId)
    if (cached !== undefined) return cached
    if (!this.atlas) this.atlas = getSpriteAtlas()
    const canvas = this.atlas?.items[itemId]
    if (!canvas) return ''
    const url = canvas.toDataURL()
    this.itemIconCache.set(itemId, url)
    return url
  }

  getHudIcons() {
    if (!this.atlas) this.atlas = getSpriteAtlas()
    return this.atlas?.hud ?? null
  }

  getEquippedLabel(engine: GameEngine): string {
    const eq = engine.getEquippedItem(engine.player)
    return eq ? getItemDef(eq.id).name : 'Bare Hands'
  }
}

function hexToABGR(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 0xff
  const g = (n >> 8) & 0xff
  const b = n & 0xff
  return (0xff << 24) | (b << 16) | (g << 8) | r
}

const MINIMAP_COLORS: Partial<Record<TileId, number>> = {
  [TileId.VOID]: hexToABGR('#1a2738'),
  [TileId.GRASS]: hexToABGR('#519e51'),
  [TileId.FLOWER]: hexToABGR('#519e51'),
  [TileId.TREE_OAK]: hexToABGR('#2b6b30'),
  [TileId.TREE_PINE]: hexToABGR('#2b6b30'),
  [TileId.SAND]: hexToABGR('#e3d76d'),
  [TileId.CACTUS]: hexToABGR('#e3d76d'),
  [TileId.WATER]: hexToABGR('#4d96f7'),
  [TileId.DEEP_WATER]: hexToABGR('#2e6ad0'),
  [TileId.ROCK]: hexToABGR('#b0b5bd'),
  [TileId.HARD_ROCK]: hexToABGR('#b0b5bd'),
  [TileId.WOOD_FLOOR]: hexToABGR('#b38d4d'),
  [TileId.WOOD_WALL]: hexToABGR('#967139'),
  [TileId.BRIDGE]: hexToABGR('#b38d4d'),
  [TileId.RAILING]: hexToABGR('#b38d4d'),
  [TileId.LADDER_UP]: hexToABGR('#ffe97d'),
  [TileId.LADDER_DOWN]: hexToABGR('#ffe97d'),
  [TileId.STAIRS_UP]: hexToABGR('#ffe97d'),
  [TileId.STAIRS_DOWN]: hexToABGR('#ffe97d'),
  [TileId.LAVA]: hexToABGR('#ef5b1f'),
  [TileId.CLOUD]: hexToABGR('#e2f0ff'),
  [TileId.CLOUD_WALL]: hexToABGR('#e2f0ff'),
  [TileId.THUNDER_CRYSTAL]: hexToABGR('#5be7ff'),
  [TileId.DUNGEON_FLOOR]: hexToABGR('#5e3d82'),
  [TileId.DUNGEON_WALL]: hexToABGR('#482c66'),
  [TileId.SNOW]: hexToABGR('#e4eef6'),
  [TileId.IRON_ORE]: hexToABGR('#f7d046'),
  [TileId.GOLD_ORE]: hexToABGR('#f7d046'),
  [TileId.GEM_ORE]: hexToABGR('#f7d046'),
  [TileId.OBSIDIAN_ORE]: hexToABGR('#f7d046'),
  [TileId.STARSTEEL_ORE]: hexToABGR('#f7d046'),
}
const DEFAULT_MINIMAP_ABGR = hexToABGR('#4c4952')

function minimapColorABGR(tile: TileId): number {
  return MINIMAP_COLORS[tile] ?? DEFAULT_MINIMAP_ABGR
}
