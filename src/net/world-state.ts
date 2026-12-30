// The part of a shared world everybody can see, kept in sync by Colyseus. Tiles, effects, chat
// and each player's own belongings travel as messages instead (see room-protocol.ts).

import { schema, t, type SchemaType } from '@colyseus/schema'
import type {
  ArmorTier,
  BossEntity,
  BossKind,
  Direction,
  FurnitureType,
  MobKind,
  PlaneId,
  ProjectileEntity,
} from '../game/types'

export const PlayerView = schema(
  {
    handle: t.string(),
    displayName: t.string(),
    tunicColor: t.string(),
    hairColor: t.string(),
    plane: t.int8<PlaneId>(),
    // Doubles, so the browser predicts from exactly the numbers the server has.
    x: t.float64(),
    y: t.float64(),
    stamina: t.float64(),
    staminaRegenDelay: t.float64(),
    maxStamina: t.uint8(),
    hunger: t.float32(),
    inBoat: t.boolean(),
    swimming: t.boolean(),
    fast: t.boolean(),
    lavaproof: t.boolean(),
    dir: t.string<Direction>(),
    walkFrame: t.uint8(),
    swinging: t.boolean(),
    hurt: t.boolean(),
    alive: t.boolean(),
    /** Connection lost; the server is holding the seat. */
    away: t.boolean(),
    hp: t.float32(),
    maxHp: t.uint16(),
    score: t.uint32(),
    level: t.uint8(),
    xp: t.uint32(),
    armor: t.string<ArmorTier | ''>(),
    carrying: t.string<FurnitureType | ''>(),
    heldItem: t.string(),
    lightRadius: t.float32(),
  },
  'PlayerView',
)
export type PlayerView = SchemaType<typeof PlayerView>

export const MobView = schema(
  {
    kind: t.string<MobKind>(),
    plane: t.int8<PlaneId>(),
    x: t.float32(),
    y: t.float32(),
    dir: t.string<Direction>(),
    hp: t.uint8(),
    maxHp: t.uint8(),
    level: t.uint8(),
    hostile: t.boolean(),
    hurt: t.boolean(),
    animFrame: t.uint8(),
  },
  'MobView',
)
export type MobView = SchemaType<typeof MobView>

export const SegmentView = schema({ x: t.float32(), y: t.float32() }, 'SegmentView')
export type SegmentView = SchemaType<typeof SegmentView>

export const BossView = schema(
  {
    kind: t.string<BossKind>(),
    name: t.string(),
    plane: t.int8<PlaneId>(),
    x: t.float32(),
    y: t.float32(),
    dir: t.string<Direction>(),
    hp: t.uint16(),
    maxHp: t.uint16(),
    phase: t.uint8<BossEntity['phase']>(),
    mood: t.string<BossEntity['state']>(),
    hurt: t.boolean(),
    defeated: t.boolean(),
    segments: t.array(SegmentView),
  },
  'BossView',
)
export type BossView = SchemaType<typeof BossView>

export const ProjectileView = schema(
  {
    kind: t.string<ProjectileEntity['kind']>(),
    plane: t.int8<PlaneId>(),
    targetPlane: t.int8<PlaneId>(),
    x: t.float32(),
    y: t.float32(),
    vx: t.float32(),
    vy: t.float32(),
    color: t.string(),
  },
  'ProjectileView',
)
export type ProjectileView = SchemaType<typeof ProjectileView>

export const DropView = schema(
  {
    itemId: t.string(),
    count: t.uint16(),
    plane: t.int8<PlaneId>(),
    x: t.float32(),
    y: t.float32(),
  },
  'DropView',
)
export type DropView = SchemaType<typeof DropView>

export const FurnitureView = schema(
  {
    type: t.string<FurnitureType>(),
    plane: t.int8<PlaneId>(),
    tx: t.uint8(),
    ty: t.uint8(),
  },
  'FurnitureView',
)
export type FurnitureView = SchemaType<typeof FurnitureView>

export const WorldState = schema(
  {
    /** World clock, refreshed once a second; browsers run it on in between. */
    timeSec: t.float32(),
    dayTime01: t.float32(),
    /** Keyed by session id, so account ids never leave the server. */
    players: t.map(PlayerView),
    mobs: t.map(MobView),
    bosses: t.map(BossView),
    projectiles: t.map(ProjectileView),
    drops: t.map(DropView),
    furniture: t.map(FurnitureView),
    /** Goes up whenever furniture is added, moved or removed. */
    furnitureRevision: t.uint32().default(0),
  },
  'WorldState',
)
export type WorldState = SchemaType<typeof WorldState>

/** What a player holds down during one simulation step. */
export const PlayerInput = schema(
  {
    moveX: t.int8(),
    moveY: t.int8(),
    sprint: t.boolean(),
    action: t.boolean(),
    interact: t.boolean(),
    /** Tile under the pointer, or -1 when not aiming with one. */
    aimX: t.int16(),
    aimY: t.int16(),
  },
  'PlayerInput',
)
export type PlayerInput = SchemaType<typeof PlayerInput>
