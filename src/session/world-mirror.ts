// Fills a display-only engine from what the server sends, so the renderer and the panels work
// the same for shared and private worlds.

import type { MapSchema } from '@colyseus/schema'
import type { GameEngine } from '../game/engine'
import { unpackEdits } from '../game/tile-codec'
import type {
  BossEntity,
  DroppedItem,
  FurnitureEntity,
  InventoryItem,
  MobEntity,
  ProjectileEntity,
  RemotePeerSnapshot,
} from '../game/types'
import type { PrivateState, WorldSnapshot } from '../net/room-protocol'
import type { BossView, DropView, MobView, PlayerView, ProjectileView, WorldState } from '../net/world-state'

/** Reads a position smoothed between server updates. */
export type ReadSmooth = (view: { x: number; y: number }, field: 'x' | 'y') => number

const HURT_FLASH_SEC = 0.5
const SWING_SEC = 0.16
/** How quickly boss tails ease toward their latest position. */
const TAIL_EASE_PER_SEC = 14

/** Updates a list to match a synchronized map, keeping the objects of things still there. */
function mirrorList<Item extends { id: string }, View>(
  items: Item[],
  views: MapSchema<View>,
  toItem: (id: string, view: View, known: Item | undefined) => Item,
): Item[] {
  const known = new Map(items.map((item) => [item.id, item]))
  const next: Item[] = []
  views.forEach((view, id) => next.push(toItem(id, view, known.get(id))))
  return next
}

function mirrorMob(id: string, view: MobView, known: MobEntity | undefined, read: ReadSmooth): MobEntity {
  const mob: MobEntity = known ?? {
    id,
    kind: view.kind,
    plane: view.plane,
    x: view.x,
    y: view.y,
    vx: 0,
    vy: 0,
    dir: view.dir,
    hp: view.hp,
    maxHp: view.maxHp,
    level: view.level,
    hostile: view.hostile,
    hurtTimer: 0,
    attackCooldown: 0,
    aiTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    animFrame: 0,
  }
  mob.plane = view.plane
  mob.x = read(view, 'x')
  mob.y = read(view, 'y')
  mob.dir = view.dir
  mob.hp = view.hp
  mob.maxHp = view.maxHp
  mob.level = view.level
  mob.hurtTimer = view.hurt ? HURT_FLASH_SEC : 0
  mob.animFrame = view.animFrame
  return mob
}

function mirrorBoss(
  id: string,
  view: BossView,
  known: BossEntity | undefined,
  read: ReadSmooth,
  dt: number,
): BossEntity {
  const boss: BossEntity = known ?? {
    id,
    kind: view.kind,
    name: view.name,
    plane: view.plane,
    x: view.x,
    y: view.y,
    vx: 0,
    vy: 0,
    dir: view.dir,
    hp: view.hp,
    maxHp: view.maxHp,
    phase: view.phase,
    state: view.mood,
    stateTimer: 0,
    attackCooldown: 0,
    hurtTimer: 0,
    dashTargetX: 0,
    dashTargetY: 0,
    segments: [],
    defeated: view.defeated,
    spawnX: view.x,
    spawnY: view.y,
  }
  boss.plane = view.plane
  boss.x = read(view, 'x')
  boss.y = read(view, 'y')
  boss.dir = view.dir
  boss.hp = view.hp
  boss.maxHp = view.maxHp
  boss.phase = view.phase
  boss.state = view.mood
  boss.hurtTimer = view.hurt ? HURT_FLASH_SEC : 0
  boss.defeated = view.defeated
  const ease = 1 - Math.exp(-TAIL_EASE_PER_SEC * dt)
  boss.segments.length = Math.min(boss.segments.length, view.segments.length)
  view.segments.forEach((target, i) => {
    const segment = (boss.segments[i] ??= { x: target.x, y: target.y })
    segment.x += (target.x - segment.x) * ease
    segment.y += (target.y - segment.y) * ease
  })
  return boss
}

function mirrorProjectile(
  id: string,
  view: ProjectileView,
  known: ProjectileEntity | undefined,
  read: ReadSmooth,
): ProjectileEntity {
  const projectile: ProjectileEntity = known ?? {
    id,
    kind: view.kind,
    ownerId: '',
    ownerTeam: 'mob',
    plane: view.plane,
    targetPlane: view.targetPlane,
    x: view.x,
    y: view.y,
    vx: view.vx,
    vy: view.vy,
    damage: 0,
    life: 1,
    color: view.color,
  }
  projectile.x = read(view, 'x')
  projectile.y = read(view, 'y')
  return projectile
}

function mirrorDrop(id: string, view: DropView, known: DroppedItem | undefined, read: ReadSmooth): DroppedItem {
  const drop: DroppedItem = known ?? {
    id,
    plane: view.plane,
    x: view.x,
    y: view.y,
    vx: 0,
    vy: 0,
    itemId: view.itemId,
    count: view.count,
    life: 90,
  }
  drop.x = read(view, 'x')
  drop.y = read(view, 'y')
  return drop
}

export function mirrorEntities(engine: GameEngine, state: WorldState, read: ReadSmooth, dt: number): void {
  engine.mobs = mirrorList(engine.mobs, state.mobs, (id, view, known) => mirrorMob(id, view, known, read))
  engine.bosses = mirrorList(engine.bosses, state.bosses, (id, view, known) =>
    mirrorBoss(id, view, known, read, dt),
  )
  engine.projectiles = mirrorList(engine.projectiles, state.projectiles, (id, view, known) =>
    mirrorProjectile(id, view, known, read),
  )
  engine.drops = mirrorList(engine.drops, state.drops, (id, view, known) => mirrorDrop(id, view, known, read))
}

export function mirrorPeers(
  engine: GameEngine,
  state: WorldState,
  selfId: string,
  read: ReadSmooth,
): void {
  for (const id of engine.remotePeers.keys()) if (!state.players.has(id)) engine.remotePeers.delete(id)
  state.players.forEach((view, id) => {
    if (id !== selfId) engine.remotePeers.set(id, describePeer(id, view, read))
  })
}

function describePeer(id: string, view: PlayerView, read: ReadSmooth): RemotePeerSnapshot {
  return {
    id,
    handle: view.handle,
    displayName: view.displayName,
    plane: view.plane,
    x: read(view, 'x'),
    y: read(view, 'y'),
    dir: view.dir,
    hp: view.hp,
    maxHp: view.maxHp,
    score: view.score,
    level: view.level || 1,
    xp: view.xp || 0,
    armor: view.armor || null,
    tunicColor: view.tunicColor,
    hairColor: view.hairColor,
    walkFrame: view.walkFrame,
    swinging: view.swinging,
    hurt: view.hurt,
    alive: view.alive,
    away: view.away,
    inBoat: view.inBoat,
    swimming: view.swimming,
    carrying: view.carrying || null,
    heldItem: view.heldItem || null,
    lightRadius: view.lightRadius,
  }
}

/** Everything about this screen's player that prediction does not decide. */
export function mirrorSelf(engine: GameEngine, view: PlayerView): void {
  const { player } = engine
  player.handle = view.handle
  player.displayName = view.displayName
  player.plane = view.plane
  player.maxStamina = view.maxStamina
  player.hunger = view.hunger
  player.hp = view.hp
  player.maxHp = view.maxHp
  player.score = view.score
  player.level = view.level || 1
  player.xp = view.xp || 0
  player.armor = view.armor || null
  player.alive = view.alive
  player.hurtTimer = view.hurt ? HURT_FLASH_SEC : 0
  player.swingTimer = view.swinging ? SWING_SEC : 0
  if (!view.carrying) player.carryingFurniture = null
  else if (player.carryingFurniture?.type !== view.carrying) {
    player.carryingFurniture = {
      id: 'carried',
      type: view.carrying,
      plane: view.plane,
      tx: 0,
      ty: 0,
      hp: 40,
      maxHp: 40,
    }
  }
}

export function mirrorFurniture(
  engine: GameEngine,
  state: WorldState,
  chests: ReadonlyMap<string, InventoryItem[]>,
): void {
  const furniture: FurnitureEntity[] = []
  state.furniture.forEach(({ type, plane, tx, ty }, id) => {
    furniture.push({ id, type, plane, tx, ty, hp: 40, maxHp: 40, chestItems: chests.get(id) })
  })
  engine.world.furniture = furniture
}

export function applySnapshot(engine: GameEngine, { tiles, chat }: WorldSnapshot): void {
  engine.world.replaceEdits(unpackEdits(tiles))
  engine.chat = chat
}

/** `hotbarSeq` is the last choice made here; an older one in the message is out of date. */
export function applyPrivateState(engine: GameEngine, self: PrivateState, hotbarSeq: number): void {
  const { player } = engine
  player.inventory = self.inventory
  player.buffs = self.buffs
  if (self.hotbarSeq >= hotbarSeq) player.hotbarIndex = self.hotbarIndex
  for (const [id, progress, completed] of self.quests) {
    const quest = engine.quests.find((q) => q.id === id)
    if (quest) Object.assign(quest, { progress, completed })
  }
  engine.day = self.day
  engine.self.scoreRushRemainingSec = self.scoreRushRemainingSec
  player.unstuckCooldown = self.unstuckCooldown || 0
  Object.assign(engine.telemetry, self.telemetry)
}
