import type { MusicTheme, SfxKind } from '../assets/audio'
import { createInitialBosses, getBossDrops, updateBossAI } from './bosses'
import {
  createBots,
  stepBotAI,
  TRADER_OFFERS,
  type BotBrain,
} from './bots'
import type { ActorEvent, WorldEffect } from './engine-events'
import { getItemDef } from './items'
import {
  applyXp,
  clampLevel,
  MIN_PLAYER_LEVEL,
  planeTravelNeedsLevel,
  requiredLevelForPlane,
  xpForHostileKill,
} from './levels'
import { moveBody, readDirection, settleBody, type MovementTraits } from './movement'
import { createPlayerSeat, type PlayerIdentity, type PlayerSeat } from './player-seat'
import {
  addItemToInventory,
  canCraft,
  countItem,
  craftRecipe,
  RECIPES,
  removeItemFromInventory,
} from './recipes'
import {
  formatPlaneLabel,
  PLANE_META,
  TILE_SIZE,
  TileId,
  UNSTUCK_COOLDOWN_SEC,
  WORLD_SIZE,
  type ActorState,
  type BossEntity,
  type BotKPIs,
  type ChatMessage,
  type Direction,
  type DroppedItem,
  type FurnitureEntity,
  type GameMode,
  type HumanTelemetryProfile,
  type MobEntity,
  type MobKind,
  type Particle,
  type PlaneId,
  type ProjectileEntity,
  type QuestChapter,
  type RemotePeerSnapshot,
  type SlashArc,
  type TileDiff,
} from './types'
import {
  getTileMineInfo,
  isSolidTile,
  isWaterTile,
  MultiPlaneWorld,
} from './world'
import { createRng } from './worldgen'

export interface InputState {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
  sprint: boolean
  action: boolean
  interact: boolean
  targetTile?: { tx: number; ty: number } | null
}

export interface EngineHooks {
  /** A human player should hear, read or open something. Never called for bots. */
  onActorEvent?: (actor: ActorState, event: ActorEvent) => void
  /** Sparks, damage numbers and slashes. Only called by a headless engine. */
  onWorldEffect?: (effect: WorldEffect) => void
  onTileDiff?: (diff: TileDiff) => void
  onChat?: (message: ChatMessage) => void
}

export interface EngineOptions {
  seed?: string | number
  worldId?: string
  mode?: GameMode
  playerId?: string
  handle?: string
  displayName?: string
  includeBots?: boolean
  /**
   * Runs without a player of its own, as the server does: people join with `addPlayer`, and
   * effects go to the hooks instead of this engine's own particles.
   */
  headless?: boolean
  /** Brings a beaten boss back after this many seconds, for worlds that many people share. */
  bossRespawnSec?: number
  hooks?: EngineHooks
}

/** Tile reach for tools and placing, in pixels from the player's centre. */
const REACH_PX = 46
/** Mobs stop spawning at this many, plus a few more for each extra player. */
const BASE_MOB_CAP = 32
const MAX_MOB_CAP = 64
/** Hostile mobs this far from every player make room for new ones once the world is full. */
const FORGOTTEN_MOB_PX = 420
const FROST_TITAN_RESPAWN_SEC = 180

const MOB_BASE_HP: Record<MobKind, number> = {
  sheep: 8,
  cow: 10,
  pig: 8,
  slime: 10,
  zombie: 14,
  skeleton: 14,
  snake: 16,
  knight: 24,
}

function hostileMaxHp(kind: MobKind, level: number): number {
  return MOB_BASE_HP[kind] + clampLevel(level) * 3
}

/** Chance-based loot from slain creatures. Counts stay small so combat is not a loot faucet. */
export const MOB_DROPS: Record<MobKind, ReadonlyArray<{ id: string; count: number; chance: number }>> = {
  zombie: [
    { id: 'cloth', count: 1, chance: 0.55 },
    { id: 'iron_ore', count: 1, chance: 0.18 },
  ],
  slime: [{ id: 'slime', count: 1, chance: 0.6 }],
  skeleton: [
    { id: 'bone', count: 1, chance: 0.55 },
    { id: 'arrow', count: 2, chance: 0.4 },
  ],
  snake: [{ id: 'snake_scale', count: 1, chance: 0.55 }],
  knight: [
    { id: 'obsidian_shard', count: 1, chance: 0.5 },
    { id: 'iron_bar', count: 1, chance: 0.22 },
  ],
  sheep: [
    { id: 'cloth', count: 1, chance: 0.6 },
    { id: 'raw_meat', count: 1, chance: 0.45 },
  ],
  cow: [
    { id: 'leather', count: 1, chance: 0.6 },
    { id: 'raw_meat', count: 1, chance: 0.5 },
  ],
  pig: [{ id: 'raw_meat', count: 1, chance: 0.6 }],
}

export class GameEngine {
  readonly world: MultiPlaneWorld
  readonly mode: GameMode
  readonly worldId: string
  readonly headless: boolean
  private readonly bossRespawnSec: number | null
  private rng: () => number
  private seq = 1

  /** Every human in this world. */
  readonly seats: PlayerSeat[] = []
  private readonly seatByActor = new Map<ActorState, PlayerSeat>()
  /** The human at this screen; null on a headless engine. */
  private readonly localSeat: PlayerSeat | null
  bots: ActorState[] = []
  botBrains = new Map<string, BotBrain>()
  remotePeers = new Map<string, RemotePeerSnapshot>()
  mobs: MobEntity[] = []
  bosses: BossEntity[] = []
  projectiles: ProjectileEntity[] = []
  drops: DroppedItem[] = []
  particles: Particle[] = []
  slashes: SlashArc[] = []
  chat: ChatMessage[] = []

  timeSec = 0
  /** 0.0..1.0 repeating over 180s; starts at bright sunlit morning 0.16! */
  dayTime01 = 0.16
  screenShake = 0
  hitStopTimer = 0
  cropGrowTimer = 0
  mobSpawnTimer = 0
  frostTitanRespawnTimer = 0
  private readonly bossHomePlanes = new Map<string, PlaneId>()
  readonly hooks: EngineHooks

  constructor(options: EngineOptions = {}) {
    this.worldId = options.worldId ?? 'world-main'
    this.mode = options.mode ?? 'survival'
    this.headless = options.headless ?? false
    this.bossRespawnSec = options.bossRespawnSec ?? null
    const isTutorial = this.mode === 'tutorial'
    this.world = new MultiPlaneWorld(options.seed ?? this.worldId, isTutorial)
    this.rng = createRng(this.world.seed ^ 0x9e3779b9)
    this.hooks = options.hooks ?? {}

    this.localSeat = this.headless
      ? null
      : this.addPlayer({
          id: options.playerId ?? 'local_hero',
          handle: options.handle ?? 'sky_crafter',
          displayName: options.displayName ?? 'Sky Crafter',
        })

    if (options.includeBots && !isTutorial) this.addBots()

    this.bosses = isTutorial ? [] : createInitialBosses(this.world)
    this.seedInitialMobs()

    for (const boss of this.bosses) this.bossHomePlanes.set(boss.id, boss.plane)

    this.announce(
      'Welcome to Adventures of the Almighty! Chop trees, climb ladders to Roof +1, or dive into Cave -1!',
    )
  }

  addPlayer(identity: PlayerIdentity): PlayerSeat {
    const { spawnX, spawnY } = this.world.generated.landmarks
    const seat = createPlayerSeat(identity, this.mode, { x: spawnX, y: spawnY })
    this.seats.push(seat)
    this.seatByActor.set(seat.actor, seat)
    return seat
  }

  removePlayer(seat: PlayerSeat): void {
    const index = this.seats.indexOf(seat)
    if (index >= 0) this.seats.splice(index, 1)
    this.seatByActor.delete(seat.actor)
  }

  /** An id nothing else in this world uses. */
  nextId(prefix: string): string {
    return `${prefix}_${this.seq++}`
  }

  addBots(): void {
    if (this.bots.length > 0) return
    const { actors, brains } = createBots(this.world)
    this.bots = actors
    this.botBrains = brains
  }

  private seatOf(actor: ActorState): PlayerSeat | undefined {
    return this.seatByActor.get(actor)
  }

  /** The human at this screen. A headless engine has none, so asking there is a bug. */
  get self(): PlayerSeat {
    if (!this.localSeat) throw new Error('A headless engine has no player of its own.')
    return this.localSeat
  }

  get player(): ActorState {
    return this.self.actor
  }

  get quests(): QuestChapter[] {
    return this.self.quests
  }

  get telemetry(): HumanTelemetryProfile {
    return this.self.telemetry
  }

  get day(): number {
    return this.self.day
  }

  set day(value: number) {
    this.self.day = value
  }

  get playSec(): number {
    return this.self.playSec
  }

  set playSec(value: number) {
    this.self.playSec = value
  }

  get scoreRushRemainingSec(): number {
    return this.self.scoreRushRemainingSec
  }

  /** Humans whose connection is up; the world only reacts to these. */
  get presentHumans(): ActorState[] {
    return this.seats.filter((seat) => !seat.away).map((seat) => seat.actor)
  }

  get allActors(): ActorState[] {
    return [...this.presentHumans, ...this.bots]
  }

  setIdentity(id: string, handle: string, displayName: string): void {
    this.player.id = id
    this.player.handle = handle
    this.player.displayName = displayName
  }

  private notify(actor: ActorState, event: ActorEvent): void {
    if (actor.isBot) return
    if (!this.headless) this.showActorEvent(event)
    this.hooks.onActorEvent?.(actor, event)
  }

  private sound(actor: ActorState, sound: SfxKind): void {
    this.notify(actor, { type: 'sound', sound })
  }

  private toast(actor: ActorState, text: string): void {
    this.notify(actor, { type: 'toast', text })
  }

  private popup(actor: ActorState, x: number, y: number, text: string, color: string): void {
    this.notify(actor, { type: 'popup', plane: actor.plane, x, y, text, color })
  }

  private impact(actor: ActorState, shake: number, freeze?: number): void {
    this.notify(actor, { type: 'impact', shake, freeze })
  }

  /** Draws the visible part of an event on this screen. Sounds and panels are up to the caller. */
  showActorEvent(event: ActorEvent): void {
    if (event.type === 'popup') this.addPopup(event)
    if (event.type === 'impact') {
      this.screenShake = Math.max(this.screenShake, event.shake)
      if (event.freeze) this.hitStopTimer = event.freeze
    }
  }

  private effect(effect: WorldEffect): void {
    if (this.headless) this.hooks.onWorldEffect?.(effect)
    else this.showWorldEffect(effect)
  }

  showWorldEffect(effect: WorldEffect): void {
    switch (effect.type) {
      case 'burst':
        this.addBurst(effect)
        break
      case 'popup':
        this.addPopup(effect)
        break
      case 'slash':
        this.slashes.push({
          plane: effect.plane,
          x: effect.x,
          y: effect.y,
          dir: effect.dir,
          color: '#ffffff',
          life: 0.14,
          maxLife: 0.14,
        })
        break
      case 'crack':
        this.world.setTileDamage(effect.plane, effect.tx, effect.ty, effect.damage)
        break
    }
  }

  private seedInitialMobs(): void {
    const cx = Math.floor(this.world.generated.landmarks.spawnX / 16)
    const cy = Math.floor(this.world.generated.landmarks.spawnY / 16)

    // Peaceful Tutorial Island: only friendly meadow animals, zero hostile ambushes!
    if (this.mode === 'tutorial') {
      this.spawnMobEntity('sheep', 0, (cx - 4) * 16 + 8, (cy + 3) * 16 + 8, false)
      this.spawnMobEntity('pig', 0, (cx + 4) * 16 + 8, (cy + 3) * 16 + 8, false)
      return
    }

    // Friendly surface animals & iconic early hostiles (Zombie + Slime right near edges!)
    const spawns: Array<{ kind: MobKind; plane: PlaneId; tx: number; ty: number; hostile: boolean }> = [
      { kind: 'sheep', plane: 0, tx: cx - 3, ty: cy + 7, hostile: false },
      { kind: 'cow', plane: 0, tx: cx + 6, ty: cy + 7, hostile: false },
      { kind: 'pig', plane: 0, tx: cx - 9, ty: cy + 6, hostile: false },
      { kind: 'slime', plane: 0, tx: cx + 9, ty: cy - 6, hostile: true },
      { kind: 'zombie', plane: 0, tx: cx - 9, ty: cy - 8, hostile: true },
      { kind: 'zombie', plane: 0, tx: cx + 12, ty: cy + 9, hostile: true },
      // Cave -1
      { kind: 'slime', plane: -1, tx: cx + 3, ty: cy + 2, hostile: true },
      { kind: 'zombie', plane: -1, tx: cx - 1, ty: cy + 5, hostile: true },
      // Cave -2
      { kind: 'skeleton', plane: -2, tx: cx + 2, ty: cy + 6, hostile: true },
      { kind: 'snake', plane: -2, tx: cx - 2, ty: cy + 4, hostile: true },
      // Depths -3
      { kind: 'knight', plane: -3, tx: cx + 1, ty: cy + 10, hostile: true },
      { kind: 'knight', plane: -3, tx: cx + 13, ty: cy + 8, hostile: true },
      { kind: 'knight', plane: -3, tx: cx - 3, ty: cy + 12, hostile: true },
      // Dungeon -4
      { kind: 'knight', plane: -4, tx: cx - 6, ty: cy + 2, hostile: true },
      { kind: 'skeleton', plane: -4, tx: cx + 6, ty: cy + 2, hostile: true },
      // Sky +2
      { kind: 'slime', plane: 2, tx: cx - 5, ty: cy - 5, hostile: true },
    ]
    for (const s of spawns) {
      this.spawnMobEntity(s.kind, s.plane, s.tx * 16 + 8, s.ty * 16 + 8, s.hostile)
    }
  }

  private spawnMobEntity(
    kind: MobKind,
    plane: PlaneId,
    x: number,
    y: number,
    hostile: boolean,
  ): MobEntity {
    const level = hostile ? this.nearestHumanLevel(plane, x, y) : MIN_PLAYER_LEVEL
    const maxHp = hostile ? hostileMaxHp(kind, level) : MOB_BASE_HP[kind]
    const mob: MobEntity = {
      id: `mob_${this.seq++}`,
      kind,
      plane,
      x,
      y,
      vx: 0,
      vy: 0,
      dir: 'down',
      hp: maxHp,
      maxHp,
      level,
      hostile,
      hurtTimer: 0,
      attackCooldown: 0.8,
      aiTimer: 0.4 + this.rng() * 1.2,
      moveDirX: 0,
      moveDirY: 0,
      animFrame: 0,
    }
    this.mobs.push(mob)
    return mob
  }

  /** Living humans on this plane; used to scale nearby hostiles. */
  private nearestHumanLevel(plane: PlaneId, x: number, y: number): number {
    let bestLevel = MIN_PLAYER_LEVEL
    let bestDist = Infinity
    for (const seat of this.seats) {
      const actor = seat.actor
      if (seat.away || actor.isBot || !actor.alive || actor.plane !== plane) continue
      const dist = Math.hypot(actor.x - x, actor.y - y)
      if (dist < bestDist) {
        bestDist = dist
        bestLevel = clampLevel(actor.level)
      }
    }
    return bestLevel
  }

  private scaleMobToNearestPlayer(mob: MobEntity): void {
    if (!mob.hostile) return
    const level = this.nearestHumanLevel(mob.plane, mob.x, mob.y)
    if (mob.level === level && mob.maxHp === hostileMaxHp(mob.kind, level)) return
    const ratio = mob.maxHp > 0 ? mob.hp / mob.maxHp : 1
    mob.level = level
    mob.maxHp = hostileMaxHp(mob.kind, level)
    mob.hp = Math.max(1, Math.min(mob.maxHp, Math.round(mob.maxHp * ratio)))
  }

  /** Keep living hostiles matched to the nearest player on their plane. */
  syncMobLevels(): void {
    for (const mob of this.mobs) this.scaleMobToNearestPlayer(mob)
  }

  private grantHostileKillXp(attacker: ActorState, mob: MobEntity): void {
    if (!mob.hostile || attacker.isBot) return
    const seat = this.seatOf(attacker)
    if (!seat) return
    const next = applyXp(attacker.level, attacker.xp, xpForHostileKill(attacker.level))
    attacker.level = next.level
    attacker.xp = next.xp
    if (next.leveled) {
      this.toast(attacker, `Reached level ${next.level}!`)
      this.syncMobLevels()
    }
  }

  getEquippedItem(actor: ActorState) {
    return actor.inventory[actor.hotbarIndex] ?? null
  }

  facingTile(actor: ActorState): { tx: number; ty: number } {
    const tx = Math.floor(actor.x / 16)
    const ty = Math.floor(actor.y / 16)
    if (actor.dir === 'up') return { tx, ty: ty - 1 }
    if (actor.dir === 'down') return { tx, ty: ty + 1 }
    if (actor.dir === 'left') return { tx: tx - 1, ty }
    return { tx: tx + 1, ty }
  }

  /** The tile a player acts on: the one they point at when it is in reach, else the one they face. */
  getTargetTile(
    actor: ActorState,
    pointedAt?: { tx: number; ty: number } | null,
  ): { tx: number; ty: number } {
    if (pointedAt && this.world.inBounds(pointedAt.tx, pointedAt.ty)) {
      const dist = Math.hypot(pointedAt.tx * 16 + 8 - actor.x, pointedAt.ty * 16 + 8 - actor.y)
      if (dist <= REACH_PX) return pointedAt
    }
    return this.facingTile(actor)
  }

  /** Evaluates whether the player's currently equipped item can be placed at (tx, ty) for ghost preview. */
  getPlacementPreviewAt(tx: number, ty: number, actor: ActorState = this.player): {
    placeable: boolean
    valid: boolean
    kind: 'tile' | 'furniture' | 'boat' | 'wheat' | null
    tileId?: TileId
    furnitureType?: FurnitureEntity['type']
    reason?: string
  } {
    if (!this.world.inBounds(tx, ty)) {
      return { placeable: false, valid: false, kind: null }
    }
    if (actor.carryingFurniture) {
      const tile = this.world.getTile(actor.plane, tx, ty)
      const valid =
        !isSolidTile(tile, false, false) &&
        tile !== TileId.STAIRS_DOWN &&
        tile !== TileId.STAIRS_UP &&
        tile !== TileId.LADDER_DOWN &&
        tile !== TileId.LADDER_UP &&
        !this.world.getFurnitureAt(actor.plane, tx, ty)
      return {
        placeable: true,
        valid,
        kind: 'furniture',
        furnitureType: actor.carryingFurniture.type,
        reason: valid ? undefined : 'Clear ground required',
      }
    }
    const eq = this.getEquippedItem(actor)
    const def = eq ? getItemDef(eq.id) : null
    if (!def) return { placeable: false, valid: false, kind: null }

    if (def.placesTile !== undefined) {
      const valid = this.world.canPlaceTileAt(actor.plane, tx, ty, def.placesTile)
      let reason: string | undefined
      if (!valid) {
        const cur = this.world.getTile(actor.plane, tx, ty)
        if (actor.plane >= 1 && cur === TileId.VOID) {
          reason = 'Connect to an adjacent floor'
        } else if (def.placesTile === TileId.BRIDGE) {
          reason = 'Place bridges over water'
        } else {
          reason = 'Clear tree or rock first'
        }
      }
      return { placeable: true, valid, kind: 'tile', tileId: def.placesTile, reason }
    }
    if (def.placesFurniture) {
      const tile = this.world.getTile(actor.plane, tx, ty)
      const valid = !isSolidTile(tile, false, false) && !this.world.getFurnitureAt(actor.plane, tx, ty)
      return {
        placeable: true,
        valid,
        kind: 'furniture',
        furnitureType: def.placesFurniture,
        reason: valid ? undefined : 'Tile is blocked',
      }
    }
    if (def.id === 'boat_item') {
      const valid = isWaterTile(this.world.getTile(actor.plane, tx, ty))
      return { placeable: true, valid, kind: 'boat', reason: valid ? undefined : 'Aim at water' }
    }
    if (def.id === 'wheat') {
      const valid = this.world.getTile(actor.plane, tx, ty) === TileId.FARMLAND
      return { placeable: true, valid, kind: 'wheat', tileId: TileId.WHEAT_1, reason: valid ? undefined : 'Till grass with Hoe first' }
    }
    return { placeable: false, valid: false, kind: null }
  }

  /** Finds a nearby interactable station/ladder/stairs/door/trader for crisp in-world [E] prompt. */
  getNearbyInteractHint(
    hoverTile?: { tx: number; ty: number } | null,
  ): { tx: number; ty: number; label: string } | null {
    const p = this.player
    if (!p.alive) return null

    // Check Wandering Trader nearby
    const trader = this.bots.find(
      (b) => b.alive && b.botRole === 'trader' && b.plane === p.plane && Math.hypot(b.x - p.x, b.y - p.y) < 38,
    )
    if (trader) {
      return { tx: Math.floor(trader.x / 16), ty: Math.floor(trader.y / 16), label: '[E] Trade' }
    }

    const candidates: Array<{ tx: number; ty: number }> = []
    if (hoverTile) {
      const dist = Math.hypot(hoverTile.tx * 16 + 8 - p.x, hoverTile.ty * 16 + 8 - p.y)
      if (dist <= 46) candidates.push(hoverTile)
    }
    const own = { tx: Math.floor(p.x / 16), ty: Math.floor(p.y / 16) }
    const face = this.facingTile(p)
    candidates.push(own, face)

    for (const c of candidates) {
      if (!this.world.inBounds(c.tx, c.ty)) continue
      if (!this.hasClearLineToTile(p, c.tx, c.ty)) continue
      const tile = this.world.getTile(p.plane, c.tx, c.ty)
      const isAdj = Math.abs(c.tx - own.tx) + Math.abs(c.ty - own.ty) <= 1
      if (isAdj && tile === TileId.LADDER_UP) {
        return { tx: c.tx, ty: c.ty, label: this.planeTravelHint(p, (p.plane + 1) as PlaneId, '[E] Climb up') }
      }
      if (isAdj && tile === TileId.LADDER_DOWN) return { tx: c.tx, ty: c.ty, label: '[E] Climb down' }
      if (isAdj && tile === TileId.STAIRS_UP) {
        const dest = (p.plane === 0 ? 2 : p.plane + 1) as PlaneId
        const open =
          p.plane === -1 ? '[E] Surface 0' : p.plane < 0 ? `[E] Cave ${p.plane + 1}` : '[E] Sky +2'
        return {
          tx: c.tx,
          ty: c.ty,
          label: this.planeTravelHint(p, dest, open),
        }
      }
      if (isAdj && tile === TileId.STAIRS_DOWN) {
        const dest = (p.plane === 2 ? 0 : p.plane - 1) as PlaneId
        const open = p.plane === 2 ? '[E] Surface 0' : p.plane === 0 ? '[E] Cave -1' : '[E] Descend'
        return {
          tx: c.tx,
          ty: c.ty,
          label: this.planeTravelHint(p, dest, open),
        }
      }
      if (tile === TileId.DOOR_CLOSED) return { tx: c.tx, ty: c.ty, label: '[E] Open door' }
      if (tile === TileId.DOOR_OPEN) return { tx: c.tx, ty: c.ty, label: '[E] Close door' }
      const furn = this.world.getFurnitureAt(p.plane, c.tx, c.ty)
      if (furn) {
        const names: Record<string, string> = {
          workbench: '[E] Workbench',
          furnace: '[E] Furnace',
          oven: '[E] Oven',
          anvil: '[E] Anvil',
          enchanter: '[E] Enchanter',
          loom: '[E] Loom',
          chest: '[E] Chest',
          bed: '[E] Sleep / Spawn',
        }
        if (names[furn.type]) return { tx: c.tx, ty: c.ty, label: names[furn.type] }
      }
    }
    return null
  }

  /** Checks line-of-sight between actor and target tile so you can never reach/interact THROUGH solid walls! */
  hasClearLineToTile(actor: ActorState, tx: number, ty: number): boolean {
    const ax = Math.floor(actor.x / 16)
    const ay = Math.floor(actor.y / 16)
    const steps = Math.max(Math.abs(tx - ax), Math.abs(ty - ay))
    if (steps <= 1) return true
    for (let i = 1; i < steps; i++) {
      const ix = Math.round(ax + ((tx - ax) * i) / steps)
      const iy = Math.round(ay + ((ty - ay) * i) / steps)
      if (ix === tx && iy === ty) continue
      const midTile = this.world.getTile(actor.plane, ix, iy)
      if (isSolidTile(midTile, true, true) && midTile !== TileId.RAILING) {
        return false
      }
    }
    return true
  }

  /** Handles direct world clicks with authentic Minecraft rules: Left = Break/Attack (or place block), Right = Place/Use! */
  clickWorld(actor: ActorState, tx: number, ty: number, button: 'left' | 'right'): boolean {
    if (!actor.alive || !this.world.inBounds(tx, ty)) return false
    const dx = tx * 16 + 8 - actor.x
    const dy = ty * 16 + 8 - actor.y
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      actor.dir =
        Math.abs(dx) >= Math.abs(dy)
          ? dx >= 0
            ? 'right'
            : 'left'
          : dy >= 0
            ? 'down'
            : 'up'
    }

    const dist = Math.hypot(dx, dy)
    const inReach = dist <= 40 && this.hasClearLineToTile(actor, tx, ty)
    const target = inReach ? { tx, ty } : this.facingTile(actor)

    const eq = this.getEquippedItem(actor)
    const def = eq ? getItemDef(eq.id) : null
    const holdingPlaceable = Boolean(
      def?.placesTile !== undefined ||
        def?.placesFurniture ||
        def?.id === 'boat_item' ||
        actor.carryingFurniture,
    )

    // Minecraft Right-Click: Interact with station/stairs/door/trader first, else Place held block/furniture!
    if (button === 'right') {
      if (this.performInteract(actor, target)) return true
      if (holdingPlaceable) {
        return this.performPrimaryAction(actor, target)
      }
      return false
    }

    // Left-click smart interact on stations, chests, beds, doors, ladders, stairs, or Trader when not placing/gloving!
    const holdingGlove = def?.toolKind === 'glove'

    if (!holdingPlaceable && !holdingGlove && inReach) {
      const trader = this.bots.find(
        (b) =>
          b.alive &&
          b.botRole === 'trader' &&
          b.plane === actor.plane &&
          Math.hypot(b.x - (tx * 16 + 8), b.y - (ty * 16 + 8)) < 20 &&
          Math.hypot(b.x - actor.x, b.y - actor.y) < 48,
      )
      if (trader) {
        this.notify(actor, { type: 'openTrader' })
        return true
      }

      const clickedFurn = this.world.getFurnitureAt(actor.plane, target.tx, target.ty)
      if (clickedFurn && clickedFurn.type !== 'lantern' && clickedFurn.type !== 'turret' && clickedFurn.type !== 'spawner') {
        return this.interactAt(actor, target.tx, target.ty)
      }

      const clickedTile = this.world.getTile(actor.plane, target.tx, target.ty)
      if (
        clickedTile === TileId.STAIRS_DOWN ||
        clickedTile === TileId.STAIRS_UP ||
        clickedTile === TileId.LADDER_DOWN ||
        (clickedTile === TileId.LADDER_UP && def?.toolKind !== 'axe')
      ) {
        return this.tryPlaneTransitionAt(actor, target.tx, target.ty)
      }
      if ((clickedTile === TileId.DOOR_CLOSED || clickedTile === TileId.DOOR_OPEN) && def?.toolKind !== 'axe') {
        return this.interactAt(actor, target.tx, target.ty)
      }
    }

    return this.performPrimaryAction(actor, target)
  }

  handleWorldClick(tx: number, ty: number, button: 'left' | 'right'): boolean {
    return this.clickWorld(this.player, tx, ty, button)
  }

  /** Finds a world tile to gently highlight during the Tutorial Island campaign or starter guide. */
  getTutorialBeacon(stepId: string): { tx: number; ty: number; label: string } | null {
    const p = this.player
    const ptx = Math.floor(p.x / 16)
    const pty = Math.floor(p.y / 16)

    const findNearest = (
      match: (t: TileId) => boolean,
      radius = 16,
    ): { tx: number; ty: number } | null => {
      let best: { tx: number; ty: number; d: number } | null = null
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const tx = ptx + dx
          const ty = pty + dy
          if (!this.world.inBounds(tx, ty)) continue
          if (match(this.world.getTile(p.plane, tx, ty))) {
            const d = dx * dx + dy * dy
            if (!best || d < best.d) best = { tx, ty, d }
          }
        }
      }
      return best ? { tx: best.tx, ty: best.ty } : null
    }

    if (stepId === 'chop_wood' || stepId === 'gather') {
      const tree = findNearest((t) => t === TileId.TREE_OAK || t === TileId.TREE_PINE)
      return tree ? { ...tree, label: 'Oak Tree' } : null
    }

    if (stepId === 'craft_planks' || stepId === 'craft') {
      const wb = this.world.furniture.find((f) => f.plane === p.plane && f.type === 'workbench')
      return wb ? { tx: wb.tx, ty: wb.ty, label: 'Workbench [E]' } : null
    }

    if (stepId === 'place_blocks') {
      return { tx: 60, ty: 64, label: 'Build here' }
    }

    if (stepId === 'mine_stone') {
      const stone = countItem(p.inventory, 'stone')
      const wood = countItem(p.inventory, 'wood')
      if (stone >= 8 && wood >= 5) {
        const wb = this.world.furniture.find((f) => f.plane === p.plane && f.type === 'workbench')
        return wb ? { tx: wb.tx, ty: wb.ty, label: 'Workbench [E]' } : null
      }
      if (stone >= 8 && wood < 5) {
        const tree = findNearest((t) => t === TileId.TREE_OAK || t === TileId.TREE_PINE)
        return tree ? { ...tree, label: 'Oak Tree' } : null
      }
      const rock = findNearest((t) => t === TileId.ROCK)
      return rock ? { ...rock, label: 'Stone Boulder' } : null
    }

    if (stepId === 'smelt_iron') {
      const hasOre =
        countItem(p.inventory, 'iron_ore') >= 3 && countItem(p.inventory, 'coal') >= 2
      if (p.plane === 0) {
        if (hasOre) {
          const fn = this.world.furniture.find((f) => f.plane === 0 && f.type === 'furnace')
          return fn ? { tx: fn.tx, ty: fn.ty, label: 'Furnace [E]' } : null
        }
        const cs = this.world.generated.landmarks.caveStairs
        return { tx: cs.tx, ty: cs.ty, label: 'Iron Mine [E]' }
      }
      if (p.plane === -1) {
        if (hasOre) {
          const up = findNearest((t) => t === TileId.STAIRS_UP, 20)
          return up ? { ...up, label: 'Surface [E]' } : null
        }
        const needCoal = countItem(p.inventory, 'coal') < 2
        const ore = findNearest((t) => (needCoal ? t === TileId.COAL_ORE : t === TileId.IRON_ORE), 14)
        return ore ? { ...ore, label: needCoal ? 'Coal Ore' : 'Iron Ore' } : null
      }
    }

    if ((stepId === 'climb_roof' || stepId === 'climb') && p.plane === 0) {
      const lad = findNearest((t) => t === TileId.LADDER_UP)
      if (lad) return { ...lad, label: 'Climb [E]' }
      return { tx: 60, ty: 64, label: 'Place Ladder' }
    }

    return null
  }

  private snapshotPrevPositions(): void {
    for (const actor of [...this.seats.map((seat) => seat.actor), ...this.bots]) {
      actor.prevX = actor.x
      actor.prevY = actor.y
      actor.prevPlane = actor.plane
    }
    for (const mob of this.mobs) {
      mob.prevX = mob.x
      mob.prevY = mob.y
      mob.prevPlane = mob.plane
    }
    for (const boss of this.bosses) {
      boss.prevX = boss.x
      boss.prevY = boss.y
      boss.prevPlane = boss.plane
    }
    for (const p of this.projectiles) {
      p.prevX = p.x
      p.prevY = p.y
    }
    for (const d of this.drops) {
      d.prevX = d.x
      d.prevY = d.y
    }
  }

  /** Advances a solo world by one frame. */
  step(dtRaw: number, input: InputState): void {
    this.advance(dtRaw, () => [input])
  }

  /** Advances the world, applying the inputs that each player sent for this step. */
  advance(dtRaw: number, inputsOf: (seat: PlayerSeat) => Iterable<InputState>): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw))
    this.snapshotPrevPositions()
    this.timeSec += dt
    this.advanceDay(dt)
    this.fadeScreenShake(dt)
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt)
      return
    }

    for (const seat of this.seats) {
      if (seat.away) continue
      this.countDownScoreRush(seat, dt)
      this.updateActorVitals(seat.actor, dt)
      for (const input of inputsOf(seat)) this.applyInput(seat, input, dt)
    }

    this.updateBots(dt)
    this.updateMobs(dt)
    this.updateBosses(dt)
    this.updateTurrets(dt)
    this.updateProjectiles(dt)
    this.updateDrops(dt)
    this.updateCropsAndSpawns(dt)
    this.updateEffects(dt)
  }

  /** Moves only what is decoration, for a screen whose world is run by a server. */
  stepVisuals(dt: number): void {
    this.fadeScreenShake(dt)
    this.updateEffects(dt)
  }

  private fadeScreenShake(dt: number): void {
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 20)
  }

  private advanceDay(dt: number): void {
    for (const seat of this.seats) if (!seat.away) seat.playSec += dt
    if (this.mode === 'tutorial') {
      this.dayTime01 = 0.2 // Keep Tutorial Island bright, sunlit, and calm
      return
    }
    const next = this.dayTime01 + dt / 180
    if (next >= 1) {
      for (const seat of this.seats) if (!seat.away) seat.day++
    }
    this.dayTime01 = next % 1
  }

  private countDownScoreRush(seat: PlayerSeat, dt: number): void {
    if (this.mode !== 'score_rush' || seat.scoreRushDone) return
    seat.scoreRushRemainingSec = Math.max(0, seat.scoreRushRemainingSec - dt)
    if (seat.scoreRushRemainingSec > 0) return
    seat.scoreRushDone = true
    seat.scoreRushFinalScore = seat.actor.score
    this.notify(seat.actor, { type: 'scoreRushFinished', score: seat.actor.score })
  }

  private applyInput(seat: PlayerSeat, input: InputState, dt: number): void {
    const { actor, telemetry } = seat
    if (!actor.alive) return
    const heading = readDirection(input)
    if (heading) {
      actor.dir = heading.dir
      const beforeX = actor.x
      const beforeY = actor.y
      this.moveActor(actor, heading.dx, heading.dy, dt, input.sprint)
      telemetry.distanceMoved += Math.hypot(actor.x - beforeX, actor.y - beforeY)
    } else {
      actor.walkFrame = 0
    }
    // Out-of-reach aim falls back to the tile in front, whatever the sender claims.
    const target = input.targetTile ? this.getTargetTile(actor, input.targetTile) : null
    if (input.action) this.performPrimaryAction(actor, target)
    if (input.interact) this.performInteract(actor, target)
  }

  /** The person a bot keeps company: the closest one, preferring its own plane. */
  private companionFor(bot: ActorState, humans: ActorState[]): ActorState | null {
    let best: ActorState | null = null
    let bestDist = Infinity
    for (const human of humans) {
      const planeGap = human.plane === bot.plane ? 0 : 1e6
      const dist = planeGap + Math.hypot(human.x - bot.x, human.y - bot.y)
      if (dist < bestDist) {
        best = human
        bestDist = dist
      }
    }
    return best
  }

  private updateBots(dt: number): void {
    const humans = this.presentHumans
    const peers = this.allActors
    for (const bot of this.bots) {
      this.updateActorVitals(bot, dt)
      const brain = this.botBrains.get(bot.id)
      const human = this.companionFor(bot, humans)
      if (brain && human && bot.alive) {
        stepBotAI(bot, brain, dt, {
          world: this.world,
          human,
          peers,
          moveActor: (a, dx, dy, stepDt, sprint) => this.moveActor(a, dx, dy, stepDt, sprint),
          performSwing: (a, targetTile) => this.performPrimaryAction(a, targetTile ?? null),
          interactAtTile: (a, ttx, tty) => this.interactAt(a, ttx, tty),
          placeTileAsActor: (a, itemId, ttx, tty) => this.placeTileItem(a, itemId, ttx, tty),
          placeFurnitureAsActor: (a, itemId, ttx, tty) => this.placeFurnitureItem(a, itemId, ttx, tty),
          useFoodOrPotion: (a, itemId) => this.consumeItem(a, itemId),
          climbTransition: (a, ttx, tty) => this.tryPlaneTransitionAt(a, ttx, tty),
          findNearestHostile: (plane, x, y, range) => this.findNearestHostileFor(plane, x, y, range),
          findNearbyDrop: (plane, x, y, range) => this.findNearbyDropFor(plane, x, y, range),
          postChat: (sender, senderId, text, plane, isBot) =>
            this.pushChat({
              id: `c_${this.seq++}`,
              sender,
              senderId,
              text,
              plane,
              at: Date.now(),
              isBot,
            }),
          rng: () => this.rng(),
        })
      }
    }
  }

  private updateActorVitals(actor: ActorState, dt: number): void {
    if (actor.unstuckCooldown > 0) {
      actor.unstuckCooldown = Math.max(0, actor.unstuckCooldown - dt)
    }
    if (!actor.alive) {
      actor.respawnTimer -= dt
      if (actor.respawnTimer <= 0) {
        actor.alive = true
        actor.hp = actor.maxHp
        actor.stamina = actor.maxStamina
        actor.hunger = actor.maxHunger
        actor.plane = actor.spawnPlane
        actor.x = actor.spawnX
        actor.y = actor.spawnY
        actor.inBoat = false
        actor.swimming = false
      }
      return
    }

    if (actor.hurtTimer > 0) actor.hurtTimer = Math.max(0, actor.hurtTimer - dt)
    if (actor.swingTimer > 0) actor.swingTimer = Math.max(0, actor.swingTimer - dt)
    if (actor.attackCooldown > 0) actor.attackCooldown = Math.max(0, actor.attackCooldown - dt)

    settleBody(this.world, actor, dt)

    // Hunger drains slowly. A full hunger bar regenerates 0.5 HP every second.
    if (this.mode !== 'creative') {
      actor.hungerTick += dt
      if (actor.hungerTick >= 26) {
        actor.hungerTick = 0
        if (actor.hunger > 0) actor.hunger = Math.max(0, actor.hunger - 0.5)
      }
      if (hungerBarFull(actor) && actor.hp < actor.maxHp) {
        actor.regenTick = (actor.regenTick ?? 0) + dt
        while (actor.regenTick >= 1) {
          actor.regenTick -= 1
          actor.hp = Math.min(actor.maxHp, actor.hp + 0.5)
        }
      } else {
        actor.regenTick = 0
      }
    } else {
      actor.stamina = actor.maxStamina
      actor.hunger = actor.maxHunger
      actor.hp = actor.maxHp
    }

    // Lava hazard check
    const tile = this.world.getTile(actor.plane, Math.floor(actor.x / 16), Math.floor(actor.y / 16))
    if (tile === TileId.LAVA && actor.buffs.lavaResistUntil < this.timeSec && actor.hurtTimer <= 0) {
      this.damageActor(actor, 3, 'Lava', 0, 0)
    }

    const wasSwimming = actor.swimming
    actor.swimming = isWaterTile(tile) && !actor.inBoat
    if (actor.swimming && !wasSwimming && !actor.isBot) this.splash(actor)

    const seat = this.seatOf(actor)
    if (seat) {
      const { telemetry } = seat
      if (actor.plane < telemetry.deepestPlaneReached) telemetry.deepestPlaneReached = actor.plane
      if (actor.plane > telemetry.highestPlaneReached) telemetry.highestPlaneReached = actor.plane
    }
  }

  private splash(actor: ActorState): void {
    this.sound(actor, 'chop')
    this.emitBurst(actor.plane, actor.x, actor.y + 4, '#bce8ff', 6)
  }

  movementTraits(actor: ActorState): MovementTraits {
    return {
      isBot: actor.isBot,
      creative: this.mode === 'creative',
      fast: actor.buffs.speedUntil > this.timeSec,
      lavaproof: actor.buffs.lavaResistUntil > this.timeSec,
    }
  }

  moveActor(
    actor: ActorState,
    dx: number,
    dy: number,
    dt: number,
    sprint = false,
  ): void {
    const wasSwimming = actor.swimming
    moveBody(this.world, actor, dx, dy, dt, sprint, this.movementTraits(actor))
    if (actor.swimming && !actor.isBot) {
      if (!wasSwimming) this.splash(actor)
      else if (this.rng() < dt * 2) this.emitBurst(actor.plane, actor.x, actor.y + 2, '#e6f8ff', 1)
    }
    actor.animTimer += dt * (sprint ? 12 : actor.swimming ? 7 : 9)
    actor.walkFrame = Math.floor(actor.animTimer) % 4
  }

  performPrimaryAction(
    actor: ActorState,
    targetOverride?: { tx: number; ty: number } | null,
  ): boolean {
    if (!actor.alive || actor.attackCooldown > 0) return false
    const seat = this.seatOf(actor)

    const target =
      targetOverride && this.world.inBounds(targetOverride.tx, targetOverride.ty)
        ? targetOverride
        : this.facingTile(actor)

    // If carrying furniture with Power Glove, drop it on target tile!
    if (actor.carryingFurniture) {
      return this.dropCarriedFurniture(actor, target)
    }

    const equipped = this.getEquippedItem(actor)
    const def = equipped ? getItemDef(equipped.id) : null

    // Food / Potion / Armor consumption
    if (def && (def.category === 'food' || def.category === 'potion' || def.category === 'armor')) {
      if (def.id === 'wheat') {
        const { tx, ty } = target
        if (this.world.getTile(actor.plane, tx, ty) === TileId.FARMLAND) {
          this.applyTileChange(actor.plane, tx, ty, TileId.WHEAT_1, actor.id)
          if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, 'wheat', 1)
          actor.attackCooldown = 0.25
          this.sound(actor, 'place')
          return true
        }
      }
      if (def.id === 'air_totem' && actor.plane >= 2) {
        const aw = this.bosses.find((b) => b.kind === 'air_wizard')
        if (aw && aw.defeated) {
          aw.defeated = false
          aw.respawnTimer = undefined
          aw.hp = aw.maxHp
          aw.plane = actor.plane
          aw.x = actor.x + 48
          aw.y = actor.y
          if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, 'air_totem', 1)
          this.sound(actor, 'boss_roar')
          this.toast(actor, 'Arch Mage re-summoned!')
          return true
        }
      }
      return this.consumeItem(actor, def.id)
    }

    // Placeable tile / Boat / Furniture
    if (def?.id === 'boat_item') {
      const { tx, ty } = target
      if (isWaterTile(this.world.getTile(actor.plane, tx, ty))) {
        actor.inBoat = true
        actor.swimming = false
        actor.x = tx * 16 + 8
        actor.y = ty * 16 + 8
        actor.attackCooldown = 0.3
        if (seat) {
          this.sound(actor, 'place')
          this.toast(actor, 'Sailing! Walk onto shore to disembark.')
        }
        return true
      } else if (actor.swimming) {
        actor.inBoat = true
        actor.swimming = false
        actor.attackCooldown = 0.3
        if (seat) {
          this.sound(actor, 'place')
          this.toast(actor, 'Sailing! Walk onto shore to disembark.')
        }
        return true
      }
    }

    if (def?.placesTile !== undefined) {
      const { tx, ty } = target
      const placed = this.placeTileItem(actor, def.id, tx, ty)
      if (!placed && seat) {
        const preview = this.getPlacementPreviewAt(tx, ty, actor)
        if (preview.reason) {
          this.popup(actor, tx * 16 + 8, ty * 16, preview.reason, '#ff9c9c')
          actor.attackCooldown = 0.3
        }
      }
      return placed
    }

    if (def?.placesFurniture) {
      const { tx, ty } = target
      const placed = this.placeFurnitureItem(actor, def.id, tx, ty)
      if (!placed && seat) {
        this.popup(actor, tx * 16 + 8, ty * 16, 'Clear tile first', '#ff9c9c')
        actor.attackCooldown = 0.3
      }
      return placed
    }

    // Power Glove pickup!
    if (def?.toolKind === 'glove') {
      const { tx, ty } = target
      const furn = this.world.getFurnitureAt(actor.plane, tx, ty)
      if (furn && furn.type !== 'spawner') {
        const removed = this.world.removeFurniture(furn.id)
        if (removed) {
          actor.carryingFurniture = removed
          actor.attackCooldown = 0.3
          if (seat) {
            this.sound(actor, 'pickup')
            this.toast(actor, `Carrying ${removed.type} — click or press Space to place`)
          }
          return true
        }
      }
    }

    // Grapple Ladder tool — instantly deploys a ladder up!
    if (def?.toolKind === 'grapple_ladder') {
      const { tx, ty } = target
      if (actor.plane >= 0 && actor.plane <= 2 && this.world.canPlaceTileAt(actor.plane, tx, ty, TileId.LADDER_UP)) {
        const diffs = this.world.placeVerticalLadder(actor.plane, tx, ty)
        for (const d of diffs) this.hooks.onTileDiff?.(d)
        this.damageToolDurability(actor)
        actor.attackCooldown = 0.35
        if (seat) {
          this.sound(actor, 'ladder')
          seat.telemetry.laddersBuilt++
          seat.telemetry.tilesPlaced++
        }
        return true
      }
    }

    // Fishing Rod
    if (def?.toolKind === 'fishing_rod') {
      const { tx, ty } = target
      if (isWaterTile(this.world.getTile(actor.plane, tx, ty))) {
        addItemToInventory(actor.inventory, 'fish', 1)
        actor.score += 18
        actor.attackCooldown = 0.7
        if (seat) {
          this.sound(actor, 'pickup')
          this.popup(actor, tx * 16 + 8, ty * 16, '+1 Fish', '#85d6ff')
        }
        return true
      }
    }

    // Stamina check for combat / mining / archery
    const stamCost = this.mode === 'creative' ? 0 : (def?.staminaCost ?? 1)
    if (actor.stamina < stamCost) {
      // Once a second at most: holding the button used to stack a popup every frame.
      if (seat && Date.now() - seat.lowStaminaShownAt > 1000) {
        seat.lowStaminaShownAt = Date.now()
        this.popup(actor, actor.x, actor.y - 10, 'Low stamina', '#f7df38')
      }
      return false
    }

    // Bow & Arrow (with Elevated Vertical Battlement Sniping onto plane below!)
    if (def?.toolKind === 'bow') {
      if (this.mode !== 'creative' && countItem(actor.inventory, 'arrow') <= 0) {
        this.toast(actor, 'Out of arrows — craft more at a workbench')
        return false
      }
      if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, 'arrow', 1)
      actor.stamina = Math.max(0, actor.stamina - stamCost)
      actor.staminaRegenDelay = 0.45
      actor.attackCooldown = 0.32
      actor.swingTimer = 0.16

      let vxDir = this.dirVector(actor.dir).x
      let vyDir = this.dirVector(actor.dir).y
      if (targetOverride) {
        const adx = targetOverride.tx * 16 + 8 - actor.x
        const ady = targetOverride.ty * 16 + 8 - actor.y
        const alen = Math.hypot(adx, ady)
        if (alen > 4) {
          vxDir = adx / alen
          vyDir = ady / alen
        }
      }
      const { tx, ty } = this.facingTile(actor)
      const frontTile = this.world.getTile(actor.plane, tx, ty)
      const targetTileFront = this.world.getTile(actor.plane, target.tx, target.ty)
      // Elevated shooting! Firing over a Railing or VOID edge on Plane +1/+2/+3 targets Plane - 1 below!
      const shootingDown =
        actor.plane >= 1 &&
        (frontTile === TileId.RAILING ||
          frontTile === TileId.VOID ||
          targetTileFront === TileId.RAILING ||
          targetTileFront === TileId.VOID)
      const targetPlane = (shootingDown ? actor.plane - 1 : actor.plane) as PlaneId
      const mult = actor.buffs.strengthUntil > this.timeSec ? 1.5 : 1
      const px = actor.x + vxDir * 10
      const py = actor.y + vyDir * 10
      this.projectiles.push({
        id: `p_${this.seq++}`,
        kind: 'arrow',
        ownerId: actor.id,
        ownerTeam: actor.botRole === 'scavenger' ? 'rival' : 'player',
        plane: actor.plane,
        targetPlane,
        x: px,
        y: py,
        prevX: px,
        prevY: py,
        vx: vxDir * 215,
        vy: vyDir * 215,
        damage: Math.round((def.damage ?? 5) * mult),
        life: 1.5,
        color: shootingDown ? '#ffe97d' : '#f2eee4',
      })
      this.damageToolDurability(actor)
      if (seat) {
        this.sound(actor, 'arrow')
        seat.telemetry.swings++
        if (shootingDown) {
          this.popup(actor, actor.x, actor.y - 12, 'Elevated shot', '#ffe97d')
        }
      }
      return true
    }

    // Melee Swing / Hoe Till / Tree Chop / Ore Mine!
    actor.stamina = Math.max(0, actor.stamina - stamCost)
    actor.staminaRegenDelay = 0.45
    actor.attackCooldown = 0.22
    actor.swingTimer = 0.16
    if (seat) seat.telemetry.swings++

    const dirVec = this.dirVector(actor.dir)
    const hitX = targetOverride ? target.tx * 16 + 8 : actor.x + dirVec.x * 16
    const hitY = targetOverride ? target.ty * 16 + 8 : actor.y + dirVec.y * 16

    this.effect({
      type: 'slash',
      plane: actor.plane,
      x: actor.x + dirVec.x * 14,
      y: actor.y + dirVec.y * 14,
      dir: actor.dir,
    })

    // 1. Check Boss hits first
    const baseDmg = def?.damage ?? 2
    const dmgMult = actor.buffs.strengthUntil > this.timeSec ? 1.5 : 1
    const dmg = Math.max(1, Math.round(baseDmg * dmgMult))

    let hitEntity = false
    for (const boss of this.bosses) {
      if (boss.defeated || boss.plane !== actor.plane) continue
      if (Math.hypot(boss.x - hitX, boss.y - hitY) < 28) {
        this.damageBoss(boss, dmg, actor)
        hitEntity = true
      }
    }

    // 2. Check Mob hits
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const mob = this.mobs[i]
      if (mob.plane !== actor.plane) continue
      if (Math.hypot(mob.x - hitX, mob.y - hitY) < 22) {
        this.damageMob(mob, dmg, actor, dirVec.x * 110, dirVec.y * 110)
        hitEntity = true
      }
    }

    if (hitEntity) {
      this.damageToolDurability(actor)
      if (seat) {
        this.sound(actor, 'hit')
        this.impact(actor, 2.5, 0.02)
        seat.telemetry.hitsLanded++
      }
      return true
    }

    // 3. Hoe tilling or Tile mining/chopping at target tile
    const { tx, ty } = target
    const targetTile = this.world.getTile(actor.plane, tx, ty)

    if (def?.toolKind === 'hoe' && (targetTile === TileId.GRASS || targetTile === TileId.DIRT)) {
      this.applyTileChange(actor.plane, tx, ty, TileId.FARMLAND, actor.id)
      this.damageToolDurability(actor)
      this.sound(actor, 'chop')
      return true
    }

    if (def?.toolKind === 'shovel' && targetTile === TileId.GRASS) {
      this.applyTileChange(actor.plane, tx, ty, TileId.PATH, actor.id)
      this.damageToolDurability(actor)
      this.sound(actor, 'chop')
      return true
    }

    const mineInfo = getTileMineInfo(targetTile, actor.plane)
    if (mineInfo) {
      // Smart auto-tool for human players: swinging a sword/hands at a tree or rock auto-uses their best Axe/Pickaxe!
      let activeDef = def
      if (
        seat &&
        mineInfo.toolPreferred !== 'any' &&
        activeDef?.toolKind !== mineInfo.toolPreferred
      ) {
        let bestIdx = -1
        let bestTier = -1
        const maxScan = Math.min(9, actor.inventory.length)
        for (let i = 0; i < maxScan; i++) {
          const cand = getItemDef(actor.inventory[i].id)
          if (cand.toolKind === mineInfo.toolPreferred && (cand.tierLevel ?? 0) > bestTier) {
            bestTier = cand.tierLevel ?? 0
            bestIdx = i
          }
        }
        if (bestIdx >= 0) {
          actor.hotbarIndex = bestIdx
          activeDef = getItemDef(actor.inventory[bestIdx].id)
        }
      }

      const toolTier = activeDef?.tierLevel ?? 0
      const matchingTool =
        mineInfo.toolPreferred === 'any' || activeDef?.toolKind === mineInfo.toolPreferred
      if (this.mode !== 'creative' && toolTier < mineInfo.minTier) {
        if (seat) {
          this.sound(actor, 'mine')
          const tierNames = ['Hand', 'Wood', 'Rock', 'Iron', 'Gold', 'Almighty', 'Obsidian']
          const needed = tierNames[mineInfo.minTier] ?? `Tier ${mineInfo.minTier}`
          this.popup(actor, tx * 16 + 8, ty * 16, `Need ${needed} Pickaxe`, '#ff9c9c')
        }
        return true
      }
      const power =
        this.mode === 'creative'
          ? 999
          : matchingTool
            ? (activeDef?.minePower ?? 2) * 2
            : Math.max(1, activeDef?.minePower ?? 1)

      const res = this.world.damageTile(actor.plane, tx, ty, power, mineInfo.hp)
      this.emitBurst(actor.plane, tx * 16 + 8, ty * 16 + 8, mineInfo.toolPreferred === 'axe' ? '#a67442' : '#cfd6e0', 5)
      if (seat) {
        this.sound(actor, mineInfo.toolPreferred === 'axe' ? 'chop' : 'mine')
        this.impact(actor, 1.5)
      }
      if (this.headless) {
        const damage = res.broken ? 0 : res.progress * mineInfo.hp
        this.effect({ type: 'crack', plane: actor.plane, tx, ty, damage })
      }
      if (res.broken) {
        this.applyTileChange(actor.plane, tx, ty, mineInfo.becomes, actor.id)
        this.spawnDrop(actor.plane, tx * 16 + 8, ty * 16 + 8, mineInfo.dropId, mineInfo.dropCount)
        if (mineInfo.bonusDropId && this.rng() < (mineInfo.bonusChance ?? 0)) {
          this.spawnDrop(actor.plane, tx * 16 + 8, ty * 16 + 8, mineInfo.bonusDropId, 1)
        }
        actor.score += mineInfo.score
        this.damageToolDurability(actor)
        if (seat) {
          seat.telemetry.tilesMined++
          this.advanceQuestForMine(seat, targetTile, mineInfo.dropId)
        }
      }
      return true
    }

    this.sound(actor, 'swing')
    return true
  }

  performInteract(
    actor: ActorState,
    targetOverride?: { tx: number; ty: number } | null,
  ): boolean {
    if (targetOverride && this.world.inBounds(targetOverride.tx, targetOverride.ty)) {
      if (this.tryPlaneTransitionAt(actor, targetOverride.tx, targetOverride.ty)) return true
      return this.interactAt(actor, targetOverride.tx, targetOverride.ty)
    }

    const ownTx = Math.floor(actor.x / 16)
    const ownTy = Math.floor(actor.y / 16)
    // 1. Check standing directly on stairs or ladder
    if (this.tryPlaneTransitionAt(actor, ownTx, ownTy)) return true

    // 2. Check tile directly in front
    const { tx, ty } = this.facingTile(actor)
    if (this.tryPlaneTransitionAt(actor, tx, ty)) return true

    return this.interactAt(actor, tx, ty)
  }

  interactAt(actor: ActorState, tx: number, ty: number): boolean {
    const seat = this.seatOf(actor)
    // Check Wandering Trader bot nearby!
    if (seat) {
      const trader = this.bots.find(
        (b) =>
          b.botRole === 'trader' &&
          b.plane === actor.plane &&
          Math.hypot(b.x - actor.x, b.y - actor.y) < 34,
      )
      if (trader) {
        this.notify(actor, { type: 'openTrader' })
        return true
      }
    }

    // Check Door toggle
    const tile = this.world.getTile(actor.plane, tx, ty)
    if (tile === TileId.DOOR_CLOSED) {
      this.applyTileChange(actor.plane, tx, ty, TileId.DOOR_OPEN, actor.id)
      this.sound(actor, 'chest')
      return true
    }
    if (tile === TileId.DOOR_OPEN) {
      this.applyTileChange(actor.plane, tx, ty, TileId.DOOR_CLOSED, actor.id)
      this.sound(actor, 'chest')
      return true
    }

    // Check Furniture stations / chests / beds!
    const furn =
      this.world.getFurnitureAt(actor.plane, tx, ty) ??
      this.world.getFurnitureAt(actor.plane, Math.floor(actor.x / 16), Math.floor(actor.y / 16))
    if (!furn) return false

    if (furn.type === 'bed') {
      actor.spawnPlane = actor.plane
      actor.spawnX = furn.tx * 16 + 8
      actor.spawnY = furn.ty * 16 + 8
      actor.hp = actor.maxHp
      if (this.dayTime01 >= 0.58) {
        this.dayTime01 = 0.12 // Skip night to sunlit morning!
      }
      if (seat) {
        this.sound(actor, 'quest')
        this.toast(actor, 'Spawn point saved! Rested until morning.')
      }
      return true
    }

    if (furn.type === 'chest') {
      if (seat) {
        this.sound(actor, 'chest')
        this.notify(actor, { type: 'openChest', chestId: furn.id })
      }
      return true
    }

    if (
      furn.type === 'workbench' ||
      furn.type === 'furnace' ||
      furn.type === 'oven' ||
      furn.type === 'anvil' ||
      furn.type === 'enchanter' ||
      furn.type === 'loom'
    ) {
      if (seat) {
        this.sound(actor, 'click')
        this.notify(actor, { type: 'openStation', station: furn.type })
      }
      return true
    }

    return false
  }

  tryPlaneTransitionAt(actor: ActorState, tx: number, ty: number): boolean {
    const seat = this.seatOf(actor)
    const tile = this.world.getTile(actor.plane, tx, ty)
    if (
      tile !== TileId.LADDER_UP &&
      tile !== TileId.STAIRS_UP &&
      tile !== TileId.LADDER_DOWN &&
      tile !== TileId.STAIRS_DOWN
    ) {
      return false
    }

    // Enforce line-of-sight and reach (cannot reach across solid walls or Hard Rock!)
    const ownTx = Math.floor(actor.x / 16)
    const ownTy = Math.floor(actor.y / 16)
    const manhattan = Math.abs(tx - ownTx) + Math.abs(ty - ownTy)
    const tileDist = Math.hypot(tx - ownTx, ty - ownTy)
    if (tileDist > 2.25 || !this.hasClearLineToTile(actor, tx, ty)) {
      if (seat && tile === TileId.STAIRS_UP && actor.plane === 0) {
        this.toast(actor, 'Sky Arena is sealed by Hard Rock — mine through with an Almighty Pickaxe.')
      }
      return false
    }

    if (tile === TileId.LADDER_UP || tile === TileId.STAIRS_UP) {
      // Authentic Minicraft+ Sky Arena gate: STAIRS_UP on Surface 0 stays sealed until Hard Rock ring is breached & player stands adjacent!
      if (tile === TileId.STAIRS_UP && actor.plane === 0 && this.mode !== 'creative') {
        const hasOpenEntry =
          !isSolidTile(this.world.getTile(0, tx + 1, ty)) ||
          !isSolidTile(this.world.getTile(0, tx - 1, ty)) ||
          !isSolidTile(this.world.getTile(0, tx, ty + 1)) ||
          !isSolidTile(this.world.getTile(0, tx, ty - 1))
        if (manhattan > 1 || !hasOpenEntry) {
          if (seat) {
            this.toast(actor, 'Sky Arena is sealed by Hard Rock — forge an Almighty Pickaxe in Depths -3.')
          }
          return false
        }
      }
      const targetPlane = (
        tile === TileId.STAIRS_UP && actor.plane === 0 ? 2 : actor.plane + 1
      ) as PlaneId
      if (targetPlane > 3) return false
      if (!this.allowPlaneTravel(actor, targetPlane)) return false
      actor.plane = targetPlane
      actor.x = tx * 16 + 8
      actor.y = ty * 16 + 8
      actor.attackCooldown = 0.3
      if (seat) {
        this.sound(actor, 'ladder')
        seat.telemetry.highestPlaneReached = Math.max(seat.telemetry.highestPlaneReached, targetPlane) as PlaneId
        this.toast(actor, `Ascended to ${PLANE_META[targetPlane].code} — ${PLANE_META[targetPlane].name}`)
        this.advanceQuestForPlane(seat, targetPlane)
      }
      return true
    }
    if (tile === TileId.LADDER_DOWN || tile === TileId.STAIRS_DOWN) {
      const targetPlane = (
        tile === TileId.STAIRS_DOWN && actor.plane === 2 ? 0 : actor.plane - 1
      ) as PlaneId
      if (targetPlane < -5) return false
      if (!this.allowPlaneTravel(actor, targetPlane)) return false
      actor.plane = targetPlane
      actor.x = tx * 16 + 8
      actor.y = ty * 16 + 8
      actor.attackCooldown = 0.3
      if (seat) {
        this.sound(actor, 'ladder')
        seat.telemetry.deepestPlaneReached = Math.min(seat.telemetry.deepestPlaneReached, targetPlane) as PlaneId
        this.toast(actor, `Descended to ${PLANE_META[targetPlane].code} — ${PLANE_META[targetPlane].name}`)
        this.advanceQuestForPlane(seat, targetPlane)
      }
      return true
    }
    return false
  }

  /** Humans must meet the destination plane's level. Bots and Tutorial Island skip the gate. */
  private allowPlaneTravel(actor: ActorState, targetPlane: PlaneId): boolean {
    const blocked = this.planeLevelBlock(actor, targetPlane)
    if (!blocked) return true
    if (this.seatOf(actor)) this.toast(actor, blocked)
    return false
  }

  private planeTravelHint(actor: ActorState, targetPlane: PlaneId, openLabel: string): string {
    const need = requiredLevelForPlane(targetPlane)
    if (!this.planeLevelBlock(actor, targetPlane)) return openLabel
    return `[E] Needs Lv ${need}`
  }

  private planeLevelBlock(actor: ActorState, targetPlane: PlaneId): string | null {
    if (this.mode === 'tutorial' || actor.isBot) return null
    if (!planeTravelNeedsLevel(actor.plane, targetPlane)) return null
    const need = requiredLevelForPlane(targetPlane)
    if (clampLevel(actor.level) >= need) return null
    if (targetPlane >= 2) return `The sky requires level ${need}.`
    return `${formatPlaneLabel(targetPlane)} requires level ${need}.`
  }

  placeTileItem(actor: ActorState, itemId: string, tx: number, ty: number): boolean {
    const seat = this.seatOf(actor)
    const def = getItemDef(itemId)
    if (def.placesTile === undefined) return false
    if (this.mode !== 'creative' && countItem(actor.inventory, itemId) <= 0) return false
    if (!this.world.canPlaceTileAt(actor.plane, tx, ty, def.placesTile)) return false

    if (def.placesTile === TileId.LADDER_UP) {
      const diffs = this.world.placeVerticalLadder(actor.plane, tx, ty)
      if (diffs.length === 0) return false
      for (const d of diffs) this.hooks.onTileDiff?.({ ...d, by: actor.id })
      if (seat) {
        this.sound(actor, 'ladder')
        seat.telemetry.laddersBuilt++
        this.toast(actor, 'Sky Ladder placed! Press E on it to climb up!')
      }
    } else {
      this.applyTileChange(actor.plane, tx, ty, def.placesTile, actor.id)
      this.sound(actor, 'place')
    }

    if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, itemId, 1)
    actor.score += 6
    actor.attackCooldown = 0.22

    if (seat) {
      seat.telemetry.tilesPlaced++
      if (def.placesTile === TileId.WOOD_FLOOR && actor.plane === 0) {
        this.advanceQuest(seat, 'ch1_shelter', 1)
      }
      if (
        actor.plane >= 1 &&
        (def.placesTile === TileId.WOOD_FLOOR ||
          def.placesTile === TileId.STONE_FLOOR ||
          def.placesTile === TileId.RAILING)
      ) {
        this.advanceQuest(seat, 'ch3_ladder_fort', 1)
      }
    }
    return true
  }

  placeFurnitureItem(actor: ActorState, itemId: string, tx: number, ty: number): boolean {
    const seat = this.seatOf(actor)
    const def = getItemDef(itemId)
    if (!def.placesFurniture) return false
    if (this.mode !== 'creative' && countItem(actor.inventory, itemId) <= 0) return false
    const tile = this.world.getTile(actor.plane, tx, ty)
    if (isSolidTile(tile, false, false) || this.world.getFurnitureAt(actor.plane, tx, ty)) {
      return false
    }
    const furn: FurnitureEntity = {
      id: `f_${this.seq++}`,
      type: def.placesFurniture,
      plane: actor.plane,
      tx,
      ty,
      ownerId: actor.id,
      hp: 40,
      maxHp: 40,
      chestItems: def.placesFurniture === 'chest' ? [] : undefined,
    }
    this.world.addFurniture(furn)
    if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, itemId, 1)
    actor.score += 15
    actor.attackCooldown = 0.25
    if (seat) {
      this.sound(actor, 'place')
      seat.telemetry.tilesPlaced++
      if (def.placesFurniture === 'workbench' && seat.telemetry.timeToWorkbenchSec === null) {
        seat.telemetry.timeToWorkbenchSec = Math.round(seat.playSec)
      }
    }
    return true
  }

  dropCarriedFurniture(
    actor: ActorState,
    targetOverride?: { tx: number; ty: number } | null,
  ): boolean {
    const carried = actor.carryingFurniture
    if (!carried) return false
    const { tx, ty } =
      targetOverride && this.world.inBounds(targetOverride.tx, targetOverride.ty)
        ? targetOverride
        : this.facingTile(actor)
    const tile = this.world.getTile(actor.plane, tx, ty)
    if (
      isSolidTile(tile, false, false) ||
      tile === TileId.STAIRS_DOWN ||
      tile === TileId.STAIRS_UP ||
      tile === TileId.LADDER_DOWN ||
      tile === TileId.LADDER_UP ||
      this.world.getFurnitureAt(actor.plane, tx, ty)
    ) {
      this.toast(actor, 'Cannot place furniture on stairs or blocked tile.')
      return false
    }
    carried.plane = actor.plane
    carried.tx = tx
    carried.ty = ty
    this.world.addFurniture(carried)
    actor.carryingFurniture = null
    actor.attackCooldown = 0.25
    this.sound(actor, 'place')
    return true
  }

  consumeItem(actor: ActorState, itemId: string): boolean {
    const seat = this.seatOf(actor)
    const def = getItemDef(itemId)
    if (this.mode !== 'creative' && countItem(actor.inventory, itemId) <= 0) return false

    if (def.armorTier) {
      actor.armor = def.armorTier
      if (seat) {
        this.sound(actor, 'craft')
        this.toast(actor, `Equipped ${def.name}!`)
      }
      return true
    }

    if (itemId === 'obsidian_heart') {
      actor.maxHp += 2
      actor.hp = actor.maxHp
      if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, itemId, 1)
      if (seat) {
        this.sound(actor, 'quest')
        this.toast(actor, 'Obsidian Heart absorbed! Permanent +2 Max HP!')
      }
      return true
    }

    if (def.potionKind) {
      if (def.potionKind === 'health') actor.hp = Math.min(actor.maxHp, actor.hp + 10)
      if (def.potionKind === 'speed') actor.buffs.speedUntil = this.timeSec + 45
      if (def.potionKind === 'light') actor.buffs.lightUntil = this.timeSec + 90
      if (def.potionKind === 'lava') actor.buffs.lavaResistUntil = this.timeSec + 60
      if (def.potionKind === 'strength') actor.buffs.strengthUntil = this.timeSec + 45
      if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, itemId, 1)
      actor.attackCooldown = 0.3
      if (seat) {
        this.sound(actor, 'eat')
        this.popup(actor, actor.x, actor.y - 10, def.name, '#b0ebff')
      }
      return true
    }

    if (def.foodHeal || def.foodHunger) {
      actor.hp = Math.min(actor.maxHp, actor.hp + (def.foodHeal ?? 0))
      actor.hunger = Math.min(actor.maxHunger, actor.hunger + (def.foodHunger ?? 0))
      if (this.mode !== 'creative') removeItemFromInventory(actor.inventory, itemId, 1)
      actor.attackCooldown = 0.25
      if (seat) {
        this.sound(actor, 'eat')
        this.popup(actor, actor.x, actor.y - 10, `+${def.foodHeal ?? 0} HP`, '#85e885')
      }
      return true
    }
    return false
  }

  craftForPlayer(recipeId: string): boolean {
    return this.craft(this.self, recipeId)
  }

  craft(seat: PlayerSeat, recipeId: string): boolean {
    const { actor, telemetry } = seat
    const free = this.mode === 'creative'
    const recipe = RECIPES.find((r) => r.id === recipeId)
    if (!recipe || !canCraft(actor.inventory, recipe, free)) return false
    if (!craftRecipe(actor.inventory, recipe, free)) return false

    actor.score += recipe.scoreReward
    telemetry.itemsCrafted++
    this.sound(actor, 'craft')
    // A full hotbar sends new items to the Bag: say so, or the item seems to vanish.
    const slot = actor.inventory.findIndex((it) => it.id === recipe.outputId)
    if (slot >= 9) this.toast(actor, `${getItemDef(recipe.outputId).name} went to your Bag`)

    if (recipe.outputId === 'workbench' && telemetry.timeToWorkbenchSec === null) {
      telemetry.timeToWorkbenchSec = Math.round(seat.playSec)
      this.advanceQuest(seat, 'ch1_shelter', 2)
    }
    if (recipe.outputId === 'iron_bar' || recipe.outputId.startsWith('iron_')) {
      this.advanceQuest(seat, 'ch2_iron_gear', 1)
    }
    if (recipe.outputId.startsWith('gem_')) this.advanceQuest(seat, 'ch5_gem_tools', 1)
    return true
  }

  executeTraderOffer(offerId: string): boolean {
    return this.trade(this.player, offerId)
  }

  trade(actor: ActorState, offerId: string): boolean {
    const offer = TRADER_OFFERS.find((o) => o.id === offerId)
    if (!offer) return false
    if (this.mode !== 'creative') {
      if (countItem(actor.inventory, offer.costItem) < offer.costCount) return false
      removeItemFromInventory(actor.inventory, offer.costItem, offer.costCount)
    }
    addItemToInventory(actor.inventory, offer.giveItem, offer.giveCount)
    actor.score += 20
    const traderBrain = this.botBrains.get('bot_trader')
    if (traderBrain) traderBrain.kpis.tradesCompleted++
    this.sound(actor, 'craft')
    this.toast(actor, `Traded with oak_tessa: +${offer.giveCount} ${getItemDef(offer.giveItem).name}`)
    return true
  }

  /** Whether the wandering trader is close enough to deal with. */
  isTraderNear(actor: ActorState): boolean {
    return this.bots.some(
      (bot) =>
        bot.alive &&
        bot.botRole === 'trader' &&
        bot.plane === actor.plane &&
        Math.hypot(bot.x - actor.x, bot.y - actor.y) < 96,
    )
  }

  selectHotbar(actor: ActorState, index: number): void {
    if (Number.isInteger(index) && index >= 0 && index < 9) actor.hotbarIndex = index
  }

  /** Nudges a stuck player two tiles to the right, even through a blocking tile. */
  unstuck(actor: ActorState): boolean {
    if (!actor.alive) return false
    if (actor.unstuckCooldown > 0) {
      const left = Math.ceil(actor.unstuckCooldown)
      const minutes = Math.floor(left / 60)
      const seconds = String(left % 60).padStart(2, '0')
      this.toast(actor, `Unstuck ready in ${minutes}:${seconds}`)
      return false
    }
    const edge = 12
    const maxX = WORLD_SIZE * TILE_SIZE - edge
    actor.x = Math.max(edge, Math.min(maxX, actor.x + 2 * TILE_SIZE))
    actor.unstuckCooldown = UNSTUCK_COOLDOWN_SEC
    return true
  }

  /** Clicking a bag slot: eat, drink or wear it, equip it, or bring it into the hotbar. */
  useSlot(actor: ActorState, index: number): void {
    const item = actor.inventory[index]
    if (!item || !actor.alive) return
    const { category } = getItemDef(item.id)
    if (category === 'food' || category === 'potion' || category === 'armor') {
      this.consumeItem(actor, item.id)
    } else {
      this.equipSlot(actor, index)
    }
  }

  /** Holds the item in a slot, swapping it with the held one when it sits outside the hotbar. */
  equipSlot(actor: ActorState, index: number): void {
    const item = actor.inventory[index]
    if (!item) return
    if (index < 9) {
      actor.hotbarIndex = index
      return
    }
    const held = actor.inventory[actor.hotbarIndex]
    if (!held) return
    actor.inventory[actor.hotbarIndex] = item
    actor.inventory[index] = held
  }

  findChest(chestId: string): FurnitureEntity | null {
    return this.world.furniture.find((f) => f.id === chestId && f.type === 'chest') ?? null
  }

  /** Moves up to five of an item between a chest and the player standing at it. */
  moveChestItem(
    actor: ActorState,
    chestId: string,
    itemId: string,
    direction: 'take' | 'put',
  ): boolean {
    const chest = this.findChest(chestId)
    if (!chest || !actor.alive || chest.plane !== actor.plane) return false
    if (Math.hypot(chest.tx * 16 + 8 - actor.x, chest.ty * 16 + 8 - actor.y) > 64) return false
    const chestItems = (chest.chestItems ??= [])
    const from = direction === 'take' ? chestItems : actor.inventory
    const to = direction === 'take' ? actor.inventory : chestItems
    const stack = from.find((it) => it.id === itemId)
    if (!stack) return false
    const count = Math.min(stack.count, 5)
    if (!removeItemFromInventory(from, itemId, count)) return false
    addItemToInventory(to, itemId, count)
    return true
  }

  private damageToolDurability(actor: ActorState): void {
    if (this.mode === 'creative') return
    const item = this.getEquippedItem(actor)
    if (!item || item.durability === undefined) return
    item.durability--
    if (item.durability <= 0) {
      const name = getItemDef(item.id).name
      actor.inventory.splice(actor.hotbarIndex, 1)
      actor.hotbarIndex = Math.max(0, Math.min(actor.hotbarIndex, actor.inventory.length - 1))
      this.toast(actor, `${name} broke!`)
    }
  }

  private damageMob(
    mob: MobEntity,
    dmg: number,
    attacker: ActorState | null,
    kbX: number,
    kbY: number,
  ): void {
    mob.hp -= dmg
    mob.hurtTimer = 0.22
    const nextX = mob.x + kbX * 0.08
    const nextY = mob.y + kbY * 0.08
    if (!this.world.isBlockedAtPixel(mob.plane, nextX, nextY, 5)) {
      mob.x = nextX
      mob.y = nextY
    }
    this.spawnPopup(mob.plane, mob.x, mob.y - 8, `-${dmg}`, '#ff9494')
    this.emitBurst(mob.plane, mob.x, mob.y, '#ff5c5c', 5)

    if (mob.hp <= 0) {
      const idx = this.mobs.indexOf(mob)
      if (idx >= 0) this.mobs.splice(idx, 1)
      if (attacker) {
        attacker.score += mob.hostile ? 25 + mob.level * 10 : 12
        const brain = this.botBrains.get(attacker.id)
        if (brain) brain.kpis.mobsSlain++
        this.grantHostileKillXp(attacker, mob)
      }

      for (const drop of MOB_DROPS[mob.kind]) {
        if (this.rng() < drop.chance) {
          this.spawnDrop(mob.plane, mob.x, mob.y, drop.id, drop.count)
        }
      }
    }
  }

  private damageBoss(boss: BossEntity, dmg: number, attacker: ActorState | null): void {
    boss.hp -= dmg
    boss.hurtTimer = 0.2
    // Arch Mage mechanic: hits briefly interrupt the volley!
    if (boss.kind === 'air_wizard' && boss.state === 'volley') {
      boss.state = 'stunned'
      boss.stateTimer = 0.45
    }
    this.spawnPopup(boss.plane, boss.x, boss.y - 14, `-${dmg}`, '#ffe97d')
    this.emitBurst(boss.plane, boss.x, boss.y, '#ffe97d', 7)

    if (boss.hp <= 0 && !boss.defeated) {
      boss.hp = 0
      boss.defeated = true
      if (attacker) attacker.score += 500
      if (this.bossRespawnSec !== null) boss.respawnTimer = this.bossRespawnSec
      this.rewardBossKill(boss, attacker)
    }
  }

  /** Everyone fighting on the boss's plane shares the credit. */
  private rewardBossKill(boss: BossEntity, attacker: ActorState | null): void {
    const heroes = this.seats.filter(
      (seat) => !seat.away && (seat.actor === attacker || seat.actor.plane === boss.plane),
    )
    if (heroes.length === 0) return
    if (boss.kind === 'frost_titan') this.frostTitanRespawnTimer = FROST_TITAN_RESPAWN_SEC
    for (const drop of getBossDrops(boss.kind)) {
      this.spawnDrop(boss.plane, boss.x, boss.y, drop.id, drop.count)
    }
    const slayer = attacker ? attacker.displayName || attacker.handle : 'A turret'
    this.announce(`${slayer} vanquished ${boss.name}!`)
    for (const seat of heroes) {
      this.sound(seat.actor, 'quest')
      this.impact(seat.actor, 8)
      seat.telemetry.bossesSlain.push(boss.kind)
      if (boss.kind === 'air_wizard') this.advanceQuest(seat, 'ch6_air_wizard', 1)
      if (boss.kind === 'obsidian_knight') this.advanceQuest(seat, 'ch7_obsidian_dungeon', 1)
      if (boss.kind === 'magma_wyrm') this.advanceQuest(seat, 'ch8_magma_wyrm', 1)
      this.notify(seat.actor, { type: 'bossDefeated', kind: boss.kind, name: boss.name })
    }
  }

  private reviveBoss(boss: BossEntity): void {
    boss.defeated = false
    boss.respawnTimer = undefined
    boss.hp = boss.maxHp
    boss.plane = this.bossHomePlanes.get(boss.id) ?? boss.plane
    boss.x = boss.spawnX
    boss.y = boss.spawnY
  }

  damageActor(
    actor: ActorState,
    rawDmg: number,
    source: string,
    kbX: number,
    kbY: number,
  ): void {
    if (!actor.alive || actor.hurtTimer > 0) return
    const seat = this.seatOf(actor)
    if (seat && (seat.away || this.mode === 'creative')) return

    const armorDef = actor.armor
      ? (getItemDef(`${actor.armor}_armor`).armorDefense ?? 0)
      : 0
    const dmg = Math.max(1, Math.round(rawDmg * (1 - armorDef)))
    actor.hp = Math.max(0, actor.hp - dmg)
    actor.hurtTimer = 0.55

    const nx = actor.x + kbX * 0.08
    const ny = actor.y + kbY * 0.08
    const canWater = !actor.isBot || actor.inBoat
    if (!this.world.isBlockedAtPixel(actor.plane, nx, ny, 5, canWater)) {
      actor.x = nx
      actor.y = ny
    }

    this.spawnPopup(actor.plane, actor.x, actor.y - 10, `-${dmg}`, '#ff4d5a')
    if (seat) {
      this.sound(actor, 'hurt')
      this.impact(actor, 5)
    }

    if (actor.hp <= 0) {
      actor.alive = false
      actor.respawnTimer = 3.0
      if (seat) {
        seat.telemetry.causeOfDeath = source
        this.toast(actor, `Defeated by ${source}! Respawning at bed/camp...`)
      } else {
        const brain = this.botBrains.get(actor.id)
        if (brain) brain.kpis.deaths++
      }
    }
  }

  private updateMobs(dt: number): void {
    const actors = this.allActors
    this.syncMobLevels()
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const mob = this.mobs[i]
      if (mob.hurtTimer > 0) mob.hurtTimer = Math.max(0, mob.hurtTimer - dt)
      if (mob.attackCooldown > 0) mob.attackCooldown = Math.max(0, mob.attackCooldown - dt)
      mob.aiTimer -= dt

      let target: ActorState | null = null
      let bestDist = mob.hostile ? 130 : 0
      if (mob.hostile) {
        for (const a of actors) {
          if (!a.alive || a.plane !== mob.plane) continue
          const d = Math.hypot(a.x - mob.x, a.y - mob.y)
          if (d < bestDist) {
            bestDist = d
            target = a
          }
        }
      }

      if (target) {
        const dx = target.x - mob.x
        const dy = target.y - mob.y
        const dist = Math.max(1, Math.hypot(dx, dy))
        const speed = mob.kind === 'snake' ? 48 : mob.kind === 'knight' ? 42 : 34

        if (mob.kind === 'skeleton' && dist < 110) {
          if (mob.attackCooldown <= 0) {
            mob.attackCooldown = 1.9
            this.projectiles.push({
              id: `mp_${this.seq++}`,
              kind: 'arrow',
              ownerId: mob.id,
              ownerTeam: 'mob',
              plane: mob.plane,
              targetPlane: mob.plane,
              x: mob.x,
              y: mob.y,
              vx: (dx / dist) * 145,
              vy: (dy / dist) * 145,
              damage: 2 + Math.floor(mob.level / 2),
              life: 1.5,
              color: '#e5e7eb',
            })
          }
        } else {
          const nx = mob.x + (dx / dist) * speed * dt
          const ny = mob.y + (dy / dist) * speed * dt
          if (!this.world.isBlockedAtPixel(mob.plane, nx, mob.y, 5)) mob.x = nx
          if (!this.world.isBlockedAtPixel(mob.plane, mob.x, ny, 5)) mob.y = ny
        }

        if (dist < 16 && mob.attackCooldown <= 0) {
          mob.attackCooldown = 1.0
          this.damageActor(
            target,
            1 + Math.floor(mob.level / 2),
            mob.kind,
            (dx / dist) * 90,
            (dy / dist) * 90,
          )
        }
      } else {
        if (mob.aiTimer <= 0) {
          mob.aiTimer = 1.4 + this.rng() * 2.2
          if (this.rng() < 0.55) {
            const ang = this.rng() * Math.PI * 2
            mob.moveDirX = Math.cos(ang)
            mob.moveDirY = Math.sin(ang)
          } else {
            mob.moveDirX = 0
            mob.moveDirY = 0
          }
        }
        const nx = mob.x + mob.moveDirX * 18 * dt
        const ny = mob.y + mob.moveDirY * 18 * dt
        if (!this.world.isBlockedAtPixel(mob.plane, nx, mob.y, 5)) mob.x = nx
        if (!this.world.isBlockedAtPixel(mob.plane, mob.x, ny, 5)) mob.y = ny
      }
      mob.animFrame = Math.floor(this.timeSec * 4 + i) % 2
    }
  }

  private updateBosses(dt: number): void {
    const actors = this.allActors
    for (const boss of this.bosses) {
      if (boss.defeated && boss.kind === 'frost_titan' && this.frostTitanRespawnTimer > 0) {
        this.frostTitanRespawnTimer -= dt
        if (this.frostTitanRespawnTimer <= 0) {
          this.reviveBoss(boss)
          this.announce('World Boss Event: The Frost Titan has awakened in the North Mountains!')
        }
        continue
      }
      if (boss.defeated && boss.respawnTimer !== undefined) {
        boss.respawnTimer -= dt
        if (boss.respawnTimer <= 0) {
          this.reviveBoss(boss)
          this.announce(`${boss.name} has returned!`)
        }
        continue
      }
      updateBossAI(boss, dt, actors, {
        spawnProjectile: (p) => this.projectiles.push(p),
        spawnMob: (m) => {
          if (this.mobs.length < 48) {
            this.scaleMobToNearestPlayer(m)
            this.mobs.push(m)
          }
        },
        damageActor: (a, dmg, src, kbX, kbY) => this.damageActor(a, dmg, src, kbX, kbY),
        emitParticle: (plane, x, y, color, count) => this.emitBurst(plane, x, y, color, count),
        onBossRoar: (b) => {
          for (const human of this.presentHumans) {
            if (human.plane !== b.plane) continue
            this.sound(human, 'boss_roar')
            this.impact(human, 5)
          }
        },
      })
    }
  }

  private updateTurrets(dt: number): void {
    for (const f of this.world.furniture) {
      if (f.type !== 'turret') continue
      f.cooldown = Math.max(0, (f.cooldown ?? 0) - dt)
      if (f.cooldown > 0) continue
      const fx = f.tx * 16 + 8
      const fy = f.ty * 16 + 8
      const target = this.findNearestHostileFor(f.plane, fx, fy, 112)
      if (!target) continue
      const dx = target.x - fx
      const dy = target.y - fy
      const dist = Math.max(1, Math.hypot(dx, dy))
      f.cooldown = 0.9
      this.projectiles.push({
        id: `tb_${this.seq++}`,
        kind: 'turret_bolt',
        ownerId: f.ownerId ?? '',
        ownerTeam: 'player',
        plane: f.plane,
        targetPlane: f.plane,
        x: fx,
        y: fy,
        vx: (dx / dist) * 190,
        vy: (dy / dist) * 190,
        damage: 5,
        life: 1.0,
        color: '#5be7ff',
      })
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]
      p.life -= dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.life <= 0) {
        this.projectiles.splice(i, 1)
        continue
      }

      // Wall impact check on target plane (railings allow arrows to fly over!)
      const tile = this.world.getTile(p.targetPlane, Math.floor(p.x / 16), Math.floor(p.y / 16))
      if (
        isSolidTile(tile, true, true) &&
        tile !== TileId.RAILING &&
        tile !== TileId.VOID
      ) {
        this.emitBurst(p.targetPlane, p.x, p.y, p.color, 3)
        this.projectiles.splice(i, 1)
        continue
      }

      if (p.ownerTeam === 'mob') {
        let hit = false
        for (const a of this.allActors) {
          if (!a.alive || a.plane !== p.targetPlane) continue
          if (Math.hypot(a.x - p.x, a.y - p.y) < 12) {
            this.damageActor(a, p.damage, p.kind, p.vx * 0.4, p.vy * 0.4)
            hit = true
            break
          }
        }
        if (hit) this.projectiles.splice(i, 1)
      } else {
        const owner = this.allActors.find((a) => a.id === p.ownerId) ?? this.localSeat?.actor ?? null
        let hit = false
        for (const boss of this.bosses) {
          if (boss.defeated || boss.plane !== p.targetPlane) continue
          if (Math.hypot(boss.x - p.x, boss.y - p.y) < 22) {
            this.damageBoss(boss, p.damage, owner)
            hit = true
            break
          }
        }
        if (!hit) {
          for (const mob of this.mobs) {
            if (mob.plane !== p.targetPlane) continue
            if (Math.hypot(mob.x - p.x, mob.y - p.y) < 14) {
              this.damageMob(mob, p.damage, owner, p.vx * 0.3, p.vy * 0.3)
              hit = true
              break
            }
          }
        }
        if (hit) this.projectiles.splice(i, 1)
      }
    }
  }

  private updateDrops(dt: number): void {
    const actors = this.allActors
    const damp = Math.pow(0.04, dt)
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]
      d.life -= dt
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.vx *= damp
      d.vy *= damp
      if (d.life <= 0) {
        this.drops.splice(i, 1)
        continue
      }
      let picked = false
      for (const a of actors) {
        if (!a.alive || a.plane !== d.plane) continue
        const dx = a.x - d.x
        const dy = a.y - d.y
        const dist = Math.hypot(dx, dy)
        // Authentic Minecraft item pickup magnet!
        if (dist < 40 && dist > 1) {
          const pull = 120 * dt
          d.x += (dx / dist) * pull
          d.y += (dy / dist) * pull
        }
        if (dist < 16) {
          addItemToInventory(a.inventory, d.itemId, d.count)
          this.sound(a, 'pickup')
          this.popup(a, d.x, d.y - 6, `+${d.count} ${getItemDef(d.itemId).name}`, '#f2e880')
          this.drops.splice(i, 1)
          picked = true
          break
        }
      }
      if (picked) continue
    }
  }

  private updateCropsAndSpawns(dt: number): void {
    this.cropGrowTimer += dt
    if (this.cropGrowTimer >= 6) {
      this.cropGrowTimer = 0
      this.growCrops()
    }
    // Peaceful Tutorial Island never spawns hostiles.
    if (this.mode === 'tutorial') return
    this.mobSpawnTimer += dt
    if (this.mobSpawnTimer >= 8) {
      this.mobSpawnTimer = 0
      this.spawnHostilesNearPlayers()
    }
  }

  /** Wheat near any player grows; a field shared by two players still grows once. */
  private growCrops(): void {
    const visited = new Set<number>()
    for (const human of this.presentHumans) {
      const cx = Math.floor(human.x / 16)
      const cy = Math.floor(human.y / 16)
      for (let ty = cy - 16; ty <= cy + 16; ty++) {
        for (let tx = cx - 16; tx <= cx + 16; tx++) {
          const key = ty * WORLD_SIZE + tx
          if (!this.world.inBounds(tx, ty) || visited.has(key)) continue
          visited.add(key)
          const tile = this.world.getTile(0, tx, ty)
          if (tile !== TileId.WHEAT_1 && tile !== TileId.WHEAT_2) continue
          if (this.rng() >= 0.35) continue
          this.applyTileChange(0, tx, ty, tile === TileId.WHEAT_1 ? TileId.WHEAT_2 : TileId.WHEAT_3)
        }
      }
    }
  }

  private spawnHostilesNearPlayers(): void {
    const humans = this.presentHumans
    const cap = Math.min(MAX_MOB_CAP, BASE_MOB_CAP + (humans.length - 1) * 8)
    const isNight = this.dayTime01 >= 0.66 && this.dayTime01 <= 0.92
    for (const { plane, x, y } of humans) {
      if (plane > 0 || (plane === 0 && !isNight)) continue
      if (this.mobs.length >= cap && !this.forgetDistantMob(humans)) return
      const ang = this.rng() * Math.PI * 2
      const dist = 120 + this.rng() * 90
      const sx = Math.max(32, Math.min(WORLD_SIZE * 16 - 32, x + Math.cos(ang) * dist))
      const sy = Math.max(32, Math.min(WORLD_SIZE * 16 - 32, y + Math.sin(ang) * dist))
      if (this.world.isBlockedAtPixel(plane, sx, sy, 6)) continue
      const pool: MobKind[] =
        plane >= -1
          ? ['zombie', 'slime']
          : plane === -2
            ? ['skeleton', 'snake']
            : ['knight', 'skeleton']
      this.spawnMobEntity(pool[Math.floor(this.rng() * pool.length)], plane, sx, sy, true)
    }
  }

  /** Drops one hostile that nobody is near, so a full world still has danger where people are. */
  private forgetDistantMob(humans: ActorState[]): boolean {
    const index = this.mobs.findIndex(
      (mob) =>
        mob.hostile &&
        !humans.some(
          (h) => h.plane === mob.plane && Math.hypot(h.x - mob.x, h.y - mob.y) < FORGOTTEN_MOB_PX,
        ),
    )
    if (index < 0) return false
    this.mobs.splice(index, 1)
    return true
  }

  private updateEffects(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life -= dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.life <= 0) this.particles.splice(i, 1)
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1)
    }
  }

  /** The music that fits where this screen's player is. */
  musicTheme(): MusicTheme {
    const { plane, x, y } = this.player
    const nearBoss = this.bosses.some(
      (b) => !b.defeated && b.plane === plane && Math.hypot(b.x - x, b.y - y) < 240,
    )
    return nearBoss ? 'boss' : PLANE_META[plane].music
  }

  private findNearestHostileFor(
    plane: PlaneId,
    x: number,
    y: number,
    maxRange: number,
  ): { x: number; y: number; isBoss: boolean; kind?: MobKind | 'boss' } | null {
    let best: { x: number; y: number; isBoss: boolean; kind?: MobKind | 'boss' } | null = null
    let bestD = maxRange
    for (const b of this.bosses) {
      if (b.defeated || b.plane !== plane) continue
      const d = Math.hypot(b.x - x, b.y - y)
      if (d < bestD) {
        bestD = d
        best = { x: b.x, y: b.y, isBoss: true, kind: 'boss' }
      }
    }
    for (const m of this.mobs) {
      if (!m.hostile || m.plane !== plane) continue
      const d = Math.hypot(m.x - x, m.y - y)
      if (d < bestD) {
        bestD = d
        best = { x: m.x, y: m.y, isBoss: false, kind: m.kind }
      }
    }
    return best
  }

  private findNearbyDropFor(
    plane: PlaneId,
    x: number,
    y: number,
    maxRange: number,
  ): { x: number; y: number; itemId: string } | null {
    let best: { x: number; y: number; itemId: string } | null = null
    let bestD = maxRange
    for (const d of this.drops) {
      if (d.plane !== plane) continue
      const dist = Math.hypot(d.x - x, d.y - y)
      if (dist < bestD) {
        bestD = dist
        best = { x: d.x, y: d.y, itemId: d.itemId }
      }
    }
    return best
  }

  private applyTileChange(
    plane: PlaneId,
    tx: number,
    ty: number,
    tile: TileId,
    by?: string,
  ): void {
    const diff = this.world.setTile(plane, tx, ty, tile)
    if (diff) {
      this.hooks.onTileDiff?.({ ...diff, by })
    }
  }

  private spawnDrop(
    plane: PlaneId,
    x: number,
    y: number,
    itemId: string,
    count: number,
  ): void {
    const ang = this.rng() * Math.PI * 2
    this.drops.push({
      id: `d_${this.seq++}`,
      plane,
      x,
      y,
      vx: Math.cos(ang) * 28,
      vy: Math.sin(ang) * 28,
      itemId,
      count,
      life: 90,
    })
  }

  emitBurst(plane: PlaneId, x: number, y: number, color: string, count: number): void {
    this.effect({ type: 'burst', plane, x, y, color, count })
  }

  spawnPopup(plane: PlaneId, x: number, y: number, text: string, color: string): void {
    this.effect({ type: 'popup', plane, x, y, text, color })
  }

  private addBurst({ plane, x, y, color, count }: Extract<WorldEffect, { type: 'burst' }>): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2
      const sp = 18 + Math.random() * 44
      this.particles.push({
        plane,
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        color,
        size: 2 + Math.floor(Math.random() * 2),
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
      })
    }
  }

  private addPopup({ plane, x, y, text, color }: Extract<WorldEffect, { type: 'popup' }>): void {
    this.particles.push({
      plane,
      x,
      y,
      vx: 0,
      vy: -22,
      color,
      size: 1,
      life: 0.9,
      maxLife: 0.9,
      text,
    })
  }

  private advanceQuestForMine(seat: PlayerSeat, tile: TileId, dropId: string): void {
    if (dropId === 'wood') this.advanceQuest(seat, 'ch1_shelter', 1)
    if (tile === TileId.GOLD_ORE || tile === TileId.LAPIS_ORE) {
      this.advanceQuest(seat, 'ch4_gold_caves', 1)
    }
  }

  private advanceQuestForPlane(seat: PlayerSeat, plane: PlaneId): void {
    if (plane === 1) {
      const ch3 = seat.quests.find((q) => q.id === 'ch3_ladder_fort')
      if (ch3 && !ch3.completed && ch3.progress === 0) {
        this.advanceQuest(seat, 'ch3_ladder_fort', 1)
      }
    }
    if (plane === -2) {
      const ch4 = seat.quests.find((q) => q.id === 'ch4_gold_caves')
      if (ch4 && !ch4.completed && ch4.progress === 0) {
        this.advanceQuest(seat, 'ch4_gold_caves', 1)
      }
    }
  }

  advanceQuest(seat: PlayerSeat, id: string, delta: number): void {
    const q = seat.quests.find((c) => c.id === id)
    if (!q || q.completed) return
    q.progress = Math.min(q.target, q.progress + delta)
    if (q.progress >= q.target) {
      q.completed = true
      seat.actor.score += q.rewardScore
      if (q.rewardItem) {
        addItemToInventory(seat.actor.inventory, q.rewardItem.id, q.rewardItem.count)
      }
      seat.telemetry.chaptersCompleted++
      this.sound(seat.actor, 'quest')
      this.notify(seat.actor, { type: 'questCompleted', questId: q.id })
    }
  }

  /** Adds a line to the chat log. `share` passes it on to the other people in the world. */
  pushChat(msg: ChatMessage, share = true): void {
    this.chat.push(msg)
    if (this.chat.length > 60) this.chat.shift()
    if (share) this.hooks.onChat?.(msg)
  }

  /** A line from the world itself. */
  private announce(text: string): void {
    this.pushChat({
      id: `realm_${this.seq++}`,
      sender: 'Realm',
      senderId: 'system',
      text,
      at: Date.now(),
      system: true,
    })
  }

  say(actor: ActorState, rawText: string): void {
    const text = rawText.trim().slice(0, 140)
    if (!text) return
    this.pushChat({
      id: `chat_${this.seq++}`,
      sender: actor.displayName || actor.handle,
      senderId: actor.id,
      text,
      plane: actor.plane,
      at: Date.now(),
      isBot: false,
    })
  }

  getOnlineRoster(): Array<{
    id: string
    handle: string
    /** What to show: the display name the player chose. */
    name: string
    plane: PlaneId
    score: number
    level?: number
    kind: 'self' | 'human' | 'bot'
    role?: string
  }> {
    const list: Array<{
      id: string
      handle: string
      name: string
      plane: PlaneId
      score: number
      level?: number
      kind: 'self' | 'human' | 'bot'
      role?: string
    }> = [
      {
        id: this.player.id,
        handle: this.player.handle,
        name: this.player.displayName || this.player.handle,
        plane: this.player.plane,
        score: this.player.score,
        level: this.player.level,
        kind: 'self',
      },
    ]
    for (const peer of this.remotePeers.values()) {
      list.push({
        id: peer.id,
        handle: peer.handle,
        name: peer.displayName || peer.handle,
        plane: peer.plane,
        score: peer.score,
        level: peer.level,
        kind: 'human',
      })
    }
    for (const bot of this.bots) {
      list.push({
        id: bot.id,
        handle: bot.handle,
        name: bot.handle,
        plane: bot.plane,
        score: bot.score,
        kind: 'bot',
        role: bot.botRole,
      })
    }
    return list
  }

  getBotKPIs(): BotKPIs[] {
    return [...this.botBrains.values()].map((b) => ({ ...b.kpis }))
  }

  getDynamicLightsForPlane(plane: PlaneId): Array<{ tx: number; ty: number; radius: number }> {
    const lights: Array<{ tx: number; ty: number; radius: number }> = []
    for (const a of this.allActors) {
      if (!a.alive || a.plane !== plane) continue
      const eq = this.getEquippedItem(a)
      const hasLantern = eq?.id === 'lantern' || countItem(a.inventory, 'lantern') > 0
      const hasTorch = eq?.id === 'torch' || countItem(a.inventory, 'torch') > 0
      let r = 2.4 // Base Minicraft close aura (~1-2 tiles around player!)
      if (hasTorch) r = Math.max(r, 4.4)
      if (hasLantern) r = Math.max(r, 6.2)
      if (a.buffs.lightUntil > this.timeSec) r = Math.max(r, 8.0)
      lights.push({ tx: a.x / 16, ty: a.y / 16, radius: r })
    }
    for (const peer of this.remotePeers.values()) {
      if (peer.plane !== plane) continue
      lights.push({ tx: peer.x / 16, ty: peer.y / 16, radius: peer.lightRadius })
    }
    return lights
  }

  private dirVector(dir: Direction): { x: number; y: number } {
    if (dir === 'up') return { x: 0, y: -1 }
    if (dir === 'down') return { x: 0, y: 1 }
    if (dir === 'left') return { x: -1, y: 0 }
    return { x: 1, y: 0 }
  }
}

/** True when every hunger icon on the HUD is filled. */
function hungerBarFull(actor: ActorState): boolean {
  return actor.hunger >= actor.maxHunger - 0.5
}
