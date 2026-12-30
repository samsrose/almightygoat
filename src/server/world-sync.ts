// Copies the simulation into the synchronized state. Colyseus sends only fields whose value
// changed, so positions are rounded to keep things that barely move quiet.

import type { MapSchema } from '@colyseus/schema'
import type { GameEngine } from '../game/engine'
import type { PlayerSeat } from '../game/player-seat'
import { countItem } from '../game/recipes'
import type { BossEntity, DroppedItem, FurnitureEntity, MobEntity, ProjectileEntity } from '../game/types'
import type { PrivateState } from '../net/room-protocol'
import {
  BossView,
  DropView,
  FurnitureView,
  MobView,
  PlayerView,
  ProjectileView,
  SegmentView,
  type WorldState,
} from '../net/world-state'

const round = (value: number) => Math.round(value * 10) / 10

/** Makes a synchronized map hold exactly these items, updating each one's view. */
function syncMap<Item extends { id: string }, View>(
  views: MapSchema<View>,
  items: Item[],
  View: new () => View,
  update: (view: View, item: Item) => void,
): void {
  const present = new Set<string>()
  for (const item of items) {
    present.add(item.id)
    const known = views.get(item.id)
    const view = known ?? new View()
    update(view, item)
    if (!known) views.set(item.id, view)
  }
  for (const id of [...views.keys()]) if (!present.has(id)) views.delete(id)
}

function updateMob(view: MobView, mob: MobEntity): void {
  view.kind = mob.kind
  view.level = mob.level
  view.hostile = mob.hostile
  view.plane = mob.plane
  view.x = round(mob.x)
  view.y = round(mob.y)
  view.dir = mob.dir
  view.hp = Math.max(0, Math.ceil(mob.hp))
  view.maxHp = mob.maxHp
  view.hurt = mob.hurtTimer > 0
  view.animFrame = mob.animFrame
}

function updateBoss(view: BossView, boss: BossEntity): void {
  view.kind = boss.kind
  view.name = boss.name
  view.plane = boss.plane
  view.x = round(boss.x)
  view.y = round(boss.y)
  view.dir = boss.dir
  view.hp = Math.max(0, Math.ceil(boss.hp))
  view.maxHp = boss.maxHp
  view.phase = boss.phase
  view.mood = boss.state
  view.hurt = boss.hurtTimer > 0
  view.defeated = boss.defeated
  while (view.segments.length > boss.segments.length) view.segments.pop()
  boss.segments.forEach((segment, i) => {
    const target = view.segments[i]
    if (target) {
      target.x = round(segment.x)
      target.y = round(segment.y)
    } else {
      view.segments.push(new SegmentView({ x: round(segment.x), y: round(segment.y) }))
    }
  })
}

function updateProjectile(view: ProjectileView, projectile: ProjectileEntity): void {
  view.kind = projectile.kind
  view.plane = projectile.plane
  view.targetPlane = projectile.targetPlane
  view.vx = projectile.vx
  view.vy = projectile.vy
  view.color = projectile.color
  view.x = round(projectile.x)
  view.y = round(projectile.y)
}

function updateDrop(view: DropView, drop: DroppedItem): void {
  view.itemId = drop.itemId
  view.count = drop.count
  view.plane = drop.plane
  view.x = round(drop.x)
  view.y = round(drop.y)
}

function updateFurniture(view: FurnitureView, furniture: FurnitureEntity): void {
  view.type = furniture.type
  view.plane = furniture.plane
  view.tx = furniture.tx
  view.ty = furniture.ty
}

/** Everything about the world except its players. */
export function syncWorld(state: WorldState, engine: GameEngine): void {
  if (Math.floor(engine.timeSec) !== Math.floor(state.timeSec)) {
    state.timeSec = engine.timeSec
    state.dayTime01 = engine.dayTime01
  }
  syncMap(state.mobs, engine.mobs, MobView, updateMob)
  syncMap(state.bosses, engine.bosses, BossView, updateBoss)
  syncMap(state.projectiles, engine.projectiles, ProjectileView, updateProjectile)
  syncMap(state.drops, engine.drops, DropView, updateDrop)
}

export function syncFurniture(state: WorldState, engine: GameEngine): void {
  syncMap(state.furniture, engine.world.furniture, FurnitureView, updateFurniture)
  state.furnitureRevision++
}

export function syncPlayer(view: PlayerView, engine: GameEngine, seat: PlayerSeat): void {
  const { actor } = seat
  const traits = engine.movementTraits(actor)
  view.handle = actor.handle
  view.displayName = actor.displayName
  view.tunicColor = actor.tunicColor
  view.hairColor = actor.hairColor
  view.plane = actor.plane
  view.x = actor.x
  view.y = actor.y
  view.stamina = actor.stamina
  view.staminaRegenDelay = actor.staminaRegenDelay
  view.maxStamina = actor.maxStamina
  view.hunger = actor.hunger
  view.inBoat = actor.inBoat
  view.swimming = actor.swimming
  view.fast = traits.fast
  view.lavaproof = traits.lavaproof
  view.dir = actor.dir
  view.walkFrame = actor.walkFrame
  view.swinging = actor.swingTimer > 0
  view.hurt = actor.hurtTimer > 0
  view.alive = actor.alive
  view.away = seat.away
  view.hp = actor.hp
  view.maxHp = actor.maxHp
  view.score = actor.score
  view.level = actor.level
  view.xp = actor.xp
  view.armor = actor.armor ?? ''
  view.carrying = actor.carryingFurniture?.type ?? ''
  view.heldItem = engine.getEquippedItem(actor)?.id ?? ''
  view.lightRadius = lightRadius(engine, seat)
}

function lightRadius(engine: GameEngine, { actor }: PlayerSeat): number {
  if (actor.buffs.lightUntil > engine.timeSec) return 8
  if (countItem(actor.inventory, 'lantern') > 0) return 6.2
  if (countItem(actor.inventory, 'torch') > 0) return 4.4
  return 2.4
}

export function describePrivateState(seat: PlayerSeat, hotbarSeq: number): PrivateState {
  const { actor, telemetry: t } = seat
  return {
    inventory: actor.inventory,
    hotbarIndex: actor.hotbarIndex,
    hotbarSeq,
    buffs: actor.buffs,
    quests: seat.quests.map((q) => [q.id, q.progress, q.completed]),
    day: seat.day,
    scoreRushRemainingSec: Math.ceil(seat.scoreRushRemainingSec),
    unstuckCooldown: Math.ceil(actor.unstuckCooldown),
    telemetry: {
      deepestPlaneReached: t.deepestPlaneReached,
      highestPlaneReached: t.highestPlaneReached,
      laddersBuilt: t.laddersBuilt,
      tilesMined: t.tilesMined,
      tilesPlaced: t.tilesPlaced,
      itemsCrafted: t.itemsCrafted,
      openedCraft: t.openedCraft,
      bossesSlain: t.bossesSlain,
    },
  }
}
