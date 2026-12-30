// Walking, swimming, sailing and sprinting for one body. The server runs this for every player
// and the browser runs the same code to predict its own, so both must stay in step: keep it
// free of randomness, clocks and anything not passed in.

import { TileId, WORLD_SIZE, type Direction, type PlaneId } from './types'
import { isWaterTile, type MultiPlaneWorld } from './world'

export interface MovingBody {
  plane: PlaneId
  x: number
  y: number
  stamina: number
  maxStamina: number
  staminaRegenDelay: number
  hunger: number
  inBoat: boolean
  swimming: boolean
}

export interface MovementTraits {
  isBot: boolean
  creative: boolean
  /** Speed potion running. */
  fast: boolean
  /** Lava potion running. */
  lavaproof: boolean
}

export interface MoveKeys {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
}

const BODY_RADIUS = 4.5
const EDGE_MARGIN = 12
const WORLD_PIXELS = WORLD_SIZE * 16

function clampToWorld(value: number): number {
  return Math.max(EDGE_MARGIN, Math.min(WORLD_PIXELS - EDGE_MARGIN, value))
}

/** Turns held keys into a unit direction, or null when standing still. */
export function readDirection(keys: MoveKeys): { dx: number; dy: number; dir: Direction } | null {
  const mx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0)
  const my = (keys.down ? 1 : 0) - (keys.up ? 1 : 0)
  if (mx === 0 && my === 0) return null
  const len = Math.hypot(mx, my)
  const dir: Direction = mx !== 0 ? (mx > 0 ? 'right' : 'left') : my > 0 ? 'down' : 'up'
  return { dx: mx / len, dy: my / len, dir }
}

/** Stamina comes back quickly at rest, and slower when hungry. */
function recoverStamina(body: MovingBody, dt: number): void {
  if (body.staminaRegenDelay > 0) {
    body.staminaRegenDelay = Math.max(0, body.staminaRegenDelay - dt)
  } else if (body.stamina < body.maxStamina) {
    const rate = body.hunger > 3 ? 4.2 : 2.1
    body.stamina = Math.min(body.maxStamina, body.stamina + rate * dt)
  }
}

function tileUnder(world: MultiPlaneWorld, body: MovingBody): TileId {
  return world.getTile(body.plane, Math.floor(body.x / 16), Math.floor(body.y / 16))
}

/** Runs once per step before moving: rests the body and steps out of a boat that reached land. */
export function settleBody(world: MultiPlaneWorld, body: MovingBody, dt: number): void {
  recoverStamina(body, dt)
  if (body.inBoat && !isWaterTile(tileUnder(world, body))) body.inBoat = false
}

function baseSpeed(body: MovingBody, traits: MovementTraits, tile: TileId, inWater: boolean): number {
  if (traits.isBot) return body.inBoat ? 58 : 42
  if (body.inBoat) return 84
  if (inWater) return tile === TileId.DEEP_WATER ? 30 : 35
  return 58
}

export function moveBody(
  world: MultiPlaneWorld,
  body: MovingBody,
  dx: number,
  dy: number,
  dt: number,
  sprint: boolean,
  traits: MovementTraits,
): void {
  const startTile = tileUnder(world, body)
  const inWater = isWaterTile(startTile) && !body.inBoat

  let speed = baseSpeed(body, traits, startTile, inWater)
  if (traits.fast) speed *= 1.32
  if (sprint && traits.creative) {
    speed *= 1.45
  } else if (sprint && body.stamina > 0.6) {
    speed *= traits.isBot ? 1.32 : inWater ? 1.42 : 1.4
    body.stamina = Math.max(0, body.stamina - (inWater ? 1.8 : 2.2) * dt)
    body.staminaRegenDelay = 0.35
  }

  const crossesWater = !traits.isBot || body.inBoat
  const crossesLava = traits.lavaproof || traits.creative
  const blocked = (x: number, y: number) =>
    world.isBlockedAtPixel(body.plane, x, y, BODY_RADIUS, crossesWater, crossesLava)

  const stepX = dx * speed * dt
  const stepY = dy * speed * dt
  const nextX = body.x + stepX
  const nextY = body.y + stepY
  // Slides gently around tree and doorway corners when walking straight at them.
  const slide = Math.min(5, speed * dt * 0.9)

  let movedX = false
  if (Math.abs(stepX) > 0.0001) {
    if (!blocked(nextX, body.y)) {
      body.x = clampToWorld(nextX)
      movedX = true
    } else if (Math.abs(stepY) < 0.0001) {
      if (!blocked(nextX, body.y - 5)) body.y = clampToWorld(body.y - slide)
      else if (!blocked(nextX, body.y + 5)) body.y = clampToWorld(body.y + slide)
    }
  }

  if (Math.abs(stepY) > 0.0001) {
    if (!blocked(body.x, nextY)) {
      body.y = clampToWorld(nextY)
    } else if (!movedX && Math.abs(stepX) < 0.0001) {
      if (!blocked(body.x - 5, nextY)) body.x = clampToWorld(body.x - slide)
      else if (!blocked(body.x + 5, nextY)) body.x = clampToWorld(body.x + slide)
    }
  }

  body.swimming = isWaterTile(tileUnder(world, body)) && !body.inBoat
}
