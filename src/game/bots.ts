import { getItemDef } from './items'
import { addItemToInventory, countItem, craftRecipe, RECIPES, removeItemFromInventory } from './recipes'
import {
  PLANE_META,
  TileId,
  WORLD_SIZE,
  type ActorState,
  type BotKPIs,
  type BotRole,
  type MobKind,
  type PlaneId,
  type TraderOffer,
} from './types'
import { getTileMineInfo, isSolidTile, type MultiPlaneWorld } from './world'

export interface BotBrain {
  actorId: string
  role: BotRole
  kpis: BotKPIs
  reactionTimer: number
  goal:
    | 'chop'
    | 'build_base'
    | 'build_second_floor'
    | 'mine'
    | 'descend'
    | 'ascend'
    | 'fight'
    | 'patrol'
    | 'farm'
    | 'retreat'
    | 'follow_raid'
  targetTx: number
  targetTy: number
  chatCooldown: number
  stuckSec: number
  lastX: number
  lastY: number
  homeTx: number
  homeTy: number
  path: Array<{ tx: number; ty: number }>
  pathGoalKey: string
  pathTimer: number
  strafeDir: 1 | -1
  strafeTimer: number
  builtCabinFloors: number
  builtCabinWalls: number
  builtUpperFloors: number
  builtUpperRailings: number
  placedDoor: boolean
  placedLadder: boolean
  placedWorkbench: boolean
  placedFurnace: boolean
  placedLantern: boolean
  placedChest: boolean
  placedCaveTorch: boolean
  farmTorches: number
  activityLabel: string
}

export const BOT_ROSTER_CONFIG: Array<{
  id: string
  handle: string
  displayName: string
  role: BotRole
  tunicColor: string
  hairColor: string
  offsetX: number
  offsetY: number
}> = [
  {
    id: 'bot_builder',
    handle: 'sky_builder',
    displayName: 'sky_builder',
    role: 'builder',
    tunicColor: '#4876c9',
    hairColor: '#4d321c',
    offsetX: -6,
    offsetY: 3,
  },
  {
    id: 'bot_miner',
    handle: 'cave_soren',
    displayName: 'cave_soren',
    role: 'miner',
    tunicColor: '#8f5d38',
    hairColor: '#262326',
    offsetX: 4,
    offsetY: -3,
  },
  {
    id: 'bot_raider',
    handle: 'anvil_z',
    displayName: 'anvil_z',
    role: 'raider',
    tunicColor: '#a63a4c',
    hairColor: '#e6c25a',
    offsetX: 2,
    offsetY: 4,
  },
  {
    id: 'bot_trader',
    handle: 'oak_tessa',
    displayName: 'oak_tessa',
    role: 'trader',
    tunicColor: '#3e8c67',
    hairColor: '#9c4a2e',
    offsetX: 3,
    offsetY: 1,
  },
  {
    id: 'bot_scavenger',
    handle: 'gem_mina',
    displayName: 'gem_mina',
    role: 'scavenger',
    tunicColor: '#7b43b8',
    hairColor: '#1f1c2b',
    offsetX: -7,
    offsetY: -5,
  },
  {
    id: 'bot_farmer',
    handle: 'pickaxe_leo',
    displayName: 'pickaxe_leo',
    role: 'farmer',
    tunicColor: '#c98a32',
    hairColor: '#5c3c22',
    offsetX: 6,
    offsetY: 3,
  },
]

export const TRADER_OFFERS: TraderOffer[] = [
  { id: 'tr_arrows', costItem: 'wood', costCount: 6, giveItem: 'arrow', giveCount: 12, label: '6 Wood → 12 Arrows' },
  { id: 'tr_lantern', costItem: 'stone', costCount: 12, giveItem: 'lantern', giveCount: 1, label: '12 Stone → 1 Lantern' },
  { id: 'tr_health_pot', costItem: 'wood', costCount: 9, giveItem: 'potion_health', giveCount: 2, label: '9 Wood → 2 Health Potions' },
  { id: 'tr_light_pot', costItem: 'stone', costCount: 9, giveItem: 'potion_light', giveCount: 2, label: '9 Stone → 2 Light Potions' },
  { id: 'tr_iron', costItem: 'wood', costCount: 15, giveItem: 'iron_bar', giveCount: 3, label: '15 Wood → 3 Iron Bars' },
  { id: 'tr_boat', costItem: 'stone', costCount: 9, giveItem: 'boat_item', giveCount: 1, label: '9 Stone → 1 Boat' },
  { id: 'tr_gem', costItem: 'gold_bar', costCount: 5, giveItem: 'gem', giveCount: 2, label: '5 Gold Bars → 2 Almighty' },
]

const BOT_CHAT_LINES: Record<BotRole, string[]> = {
  builder: [
    'putting up a 2-story ladder watchtower west of spawn',
    'adding railings on Roof +1 so we can shoot zombies below',
    'spare workbench and lantern ready at the cabin',
    'expanding the upper deck',
  ],
  miner: [
    'heading down to Cave -1 for iron and coal',
    'found a gold vein in Cave -2',
    'bring a lantern before going past Cave -1',
    'smelting iron bars soon',
  ],
  raider: [
    'anyone want to raid the Arch Mage on Sky +2?',
    'watching your flank with iron gear',
    'Obsidian Knight hits hard, bring health potions',
    'cleared a couple mobs near camp',
  ],
  trader: [
    'trading lanterns, arrows, and potions at the plaza (press E)',
    'fresh iron bars and potions in stock',
    'walk up and press E or click me to trade',
  ],
  scavenger: [
    'racing to the cave veins first',
    'grabbing ore before nightfall',
    'close call with a creeper, healing up',
  ],
  farmer: [
    'planted wheat by the east shore',
    'lighting torches along the farm path',
    'harvesting fresh wheat for bread',
  ],
}

export function createBots(world: MultiPlaneWorld): {
  actors: ActorState[]
  brains: Map<string, BotBrain>
} {
  const spawnTx = Math.floor(world.generated.landmarks.spawnX / 16)
  const spawnTy = Math.floor(world.generated.landmarks.spawnY / 16)
  const actors: ActorState[] = []
  const brains = new Map<string, BotBrain>()

  for (const cfg of BOT_ROSTER_CONFIG) {
    const startTx = spawnTx + cfg.offsetX
    const startTy = spawnTy + cfg.offsetY
    const x = startTx * 16 + 8
    const y = startTy * 16 + 8
    const actor: ActorState = {
      id: cfg.id,
      handle: cfg.handle,
      displayName: cfg.displayName,
      isBot: true,
      botRole: cfg.role,
      plane: 0,
      x,
      y,
      prevX: x,
      prevY: y,
      prevPlane: 0,
      vx: 0,
      vy: 0,
      dir: 'down',
      hp: 20,
      maxHp: 20,
      stamina: 10,
      maxStamina: 10,
      staminaRegenDelay: 0,
      hunger: 10,
      maxHunger: 10,
      hungerTick: 0,
      score: 60,
      armor: cfg.role === 'raider' ? 'iron' : null,
      tunicColor: cfg.tunicColor,
      hairColor: cfg.hairColor,
      inBoat: false,
      swimming: false,
      carryingFurniture: null,
      inventory: [
        { id: cfg.role === 'raider' ? 'iron_sword' : 'wood_sword', count: 1, durability: 80, maxDurability: 80 },
        { id: cfg.role === 'miner' ? 'rock_pickaxe' : 'wood_pickaxe', count: 1, durability: 75, maxDurability: 75 },
        { id: 'wood_axe', count: 1, durability: 45, maxDurability: 45 },
        { id: 'wood_hoe', count: 1, durability: 45, maxDurability: 45 },
        { id: 'apple', count: 5 },
        { id: 'torch', count: 6 },
        ...(cfg.role === 'builder'
          ? [
              { id: 'wood', count: 10 },
              { id: 'wood_bow', count: 1, durability: 60, maxDurability: 60 },
              { id: 'arrow', count: 14 },
            ]
          : []),
        ...(cfg.role === 'miner' ? [{ id: 'lantern', count: 1 }] : []),
        ...(cfg.role === 'farmer' ? [{ id: 'wheat', count: 8 }, { id: 'boat_item', count: 1 }] : []),
        ...(cfg.role === 'raider'
          ? [
              { id: 'iron_bow', count: 1, durability: 100, maxDurability: 100 },
              { id: 'arrow', count: 28 },
              { id: 'potion_health', count: 2 },
            ]
          : []),
        ...(cfg.role === 'scavenger'
          ? [{ id: 'potion_health', count: 2 }, { id: 'wood_bow', count: 1, durability: 50, maxDurability: 50 }, { id: 'arrow', count: 10 }]
          : []),
      ],
      hotbarIndex: 0,
      spawnPlane: 0,
      spawnX: x,
      spawnY: y,
      hurtTimer: 0,
      swingTimer: 0,
      attackCooldown: 0,
      animTimer: 0,
      walkFrame: 0,
      buffs: { speedUntil: 0, lightUntil: 0, lavaResistUntil: 0, strengthUntil: 0 },
      alive: true,
      respawnTimer: 0,
    }

    const homeTx = cfg.role === 'builder' ? spawnTx - 5 : startTx
    const homeTy = cfg.role === 'builder' ? spawnTy + 4 : startTy

    const brain: BotBrain = {
      actorId: cfg.id,
      role: cfg.role,
      kpis: {
        id: cfg.id,
        handle: cfg.handle,
        role: cfg.role,
        blocksMined: 0,
        itemsCrafted: 0,
        floorsBuilt: 0,
        laddersBuilt: 0,
        bossesAssisted: 0,
        mobsSlain: 0,
        tradesCompleted: 0,
        deaths: 0,
        score: actor.score,
        deepestPlane: 0,
        highestPlane: 0,
      },
      reactionTimer: 0.14 + Math.random() * 0.16,
      goal:
        cfg.role === 'builder'
          ? 'chop'
          : cfg.role === 'miner'
            ? 'descend'
            : cfg.role === 'farmer'
              ? 'farm'
              : cfg.role === 'trader'
                ? 'patrol'
                : 'chop',
      targetTx: homeTx,
      targetTy: homeTy,
      chatCooldown: 18 + Math.random() * 28,
      stuckSec: 0,
      lastX: x,
      lastY: y,
      homeTx,
      homeTy,
      path: [],
      pathGoalKey: '',
      pathTimer: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 1.2,
      builtCabinFloors: 0,
      builtCabinWalls: 0,
      builtUpperFloors: 0,
      builtUpperRailings: 0,
      placedDoor: false,
      placedLadder: false,
      placedWorkbench: false,
      placedFurnace: false,
      placedLantern: false,
      placedChest: false,
      placedCaveTorch: false,
      farmTorches: 0,
      activityLabel: cfg.role,
    }

    actors.push(actor)
    brains.set(cfg.id, brain)
  }

  return { actors, brains }
}

export interface HostileTargetInfo {
  x: number
  y: number
  isBoss: boolean
  kind?: MobKind | 'boss'
}

export interface BotActionHooks {
  world: MultiPlaneWorld
  human: ActorState
  peers: ActorState[]
  moveActor(actor: ActorState, dx: number, dy: number, dt: number, sprint?: boolean): void
  performSwing(actor: ActorState, targetTile?: { tx: number; ty: number } | null): boolean
  interactAtTile(actor: ActorState, tx: number, ty: number): boolean
  placeTileAsActor(actor: ActorState, itemId: string, tx: number, ty: number): boolean
  placeFurnitureAsActor(actor: ActorState, itemId: string, tx: number, ty: number): boolean
  useFoodOrPotion(actor: ActorState, itemId: string): boolean
  climbTransition(actor: ActorState, tx: number, ty: number): boolean
  findNearestHostile(
    plane: PlaneId,
    x: number,
    y: number,
    maxRange: number,
  ): HostileTargetInfo | null
  findNearbyDrop?(
    plane: PlaneId,
    x: number,
    y: number,
    maxRange: number,
  ): { x: number; y: number; itemId: string } | null
  postChat(sender: string, senderId: string, text: string, plane: PlaneId, isBot: boolean): void
  rng(): number
}

function faceToward(actor: ActorState, dx: number, dy: number): void {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax < 0.05 && ay < 0.05) return
  // Hysteresis prevents bots from rapidly twitching left/down on diagonal paths!
  const isHoriz = actor.dir === 'left' || actor.dir === 'right'
  if (isHoriz) {
    if (ay > ax * 1.28) {
      actor.dir = dy >= 0 ? 'down' : 'up'
    } else if (ax > 0.1) {
      actor.dir = dx >= 0 ? 'right' : 'left'
    }
  } else {
    if (ax > ay * 1.28) {
      actor.dir = dx >= 0 ? 'right' : 'left'
    } else if (ay > 0.1) {
      actor.dir = dy >= 0 ? 'down' : 'up'
    }
  }
}

function selectBestItem(actor: ActorState, predicate: (id: string) => boolean): boolean {
  let bestIdx = -1
  let bestTier = -1
  for (let i = 0; i < actor.inventory.length; i++) {
    const it = actor.inventory[i]
    if (!predicate(it.id)) continue
    const tier = getItemDef(it.id).tierLevel ?? 0
    if (tier >= bestTier) {
      bestTier = tier
      bestIdx = i
    }
  }
  if (bestIdx >= 0) {
    actor.hotbarIndex = bestIdx
    return true
  }
  return false
}

function findNearbyTile(
  world: MultiPlaneWorld,
  plane: PlaneId,
  cx: number,
  cy: number,
  radius: number,
  match: (t: TileId, tx: number, ty: number) => boolean,
): { tx: number; ty: number } | null {
  let best: { tx: number; ty: number } | null = null
  let bestD = Infinity
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx
      const ty = cy + dy
      if (!world.inBounds(tx, ty)) continue
      const t = world.getTile(plane, tx, ty)
      if (match(t, tx, ty)) {
        const d = dx * dx + dy * dy
        if (d < bestD) {
          bestD = d
          best = { tx, ty }
        }
      }
    }
  }
  return best
}

const BOT_BODY_RADIUS = 4.5

function botBodyBlocked(world: MultiPlaneWorld, actor: ActorState, x = actor.x, y = actor.y): boolean {
  return world.isBlockedAtPixel(actor.plane, x, y, BOT_BODY_RADIUS, actor.inBoat, false)
}

/** Snap a bot out of a wall it is overlapping so collision does not pin it in place. */
function unstickBlockedBot(actor: ActorState, brain: BotBrain, hooks: BotActionHooks): boolean {
  if (!botBodyBlocked(hooks.world, actor)) return false
  const tx = Math.floor(actor.x / 16)
  const ty = Math.floor(actor.y / 16)
  const candidates: Array<[number, number]> = [
    [tx, ty],
    [brain.homeTx, brain.homeTy],
    [tx + 1, ty],
    [tx - 1, ty],
    [tx, ty + 1],
    [tx, ty - 1],
    [tx + 1, ty + 1],
    [tx - 1, ty + 1],
  ]
  for (const [cx, cy] of candidates) {
    if (!hooks.world.inBounds(cx, cy)) continue
    const px = cx * 16 + 8
    const py = cy * 16 + 8
    if (!botBodyBlocked(hooks.world, actor, px, py)) {
      actor.x = px
      actor.y = py
      actor.vx = 0
      actor.vy = 0
      brain.path = []
      brain.pathTimer = 0
      return true
    }
  }
  return false
}

function isWalkableForBot(
  world: MultiPlaneWorld,
  actor: ActorState,
  tx: number,
  ty: number,
): boolean {
  if (!world.inBounds(tx, ty)) return false
  const t = world.getTile(actor.plane, tx, ty)
  if (isSolidTile(t, actor.inBoat, false)) return false
  const furn = world.getFurnitureAt(actor.plane, tx, ty)
  if (furn && furn.type !== 'bed') return false
  return true
}

/**
 * Fast bounded local A* grid pathfinder (max 180 expanded nodes, <0.03ms).
 * If goal tile is solid (e.g. a tree/ore to mine or furniture to approach), stops adjacent to goal!
 */
export function findLocalPath(
  world: MultiPlaneWorld,
  actor: ActorState,
  startTx: number,
  startTy: number,
  goalTx: number,
  goalTy: number,
): Array<{ tx: number; ty: number }> {
  const goalSolid = !isWalkableForBot(world, actor, goalTx, goalTy)
  if (!goalSolid && startTx === goalTx && startTy === goalTy) return []
  if (goalSolid && Math.abs(startTx - goalTx) + Math.abs(startTy - goalTy) <= 1) return []

  const pad = 7
  const minX = Math.max(0, Math.min(startTx, goalTx) - pad)
  const maxX = Math.min(WORLD_SIZE - 1, Math.max(startTx, goalTx) + pad)
  const minY = Math.max(0, Math.min(startTy, goalTy) - pad)
  const maxY = Math.min(WORLD_SIZE - 1, Math.max(startTy, goalTy) + pad)
  const spanW = maxX - minX + 1
  const spanH = maxY - minY + 1
  const total = spanW * spanH
  if (total > 1200) return [{ tx: goalTx, ty: goalTy }]

  const idxOf = (tx: number, ty: number) => (ty - minY) * spanW + (tx - minX)
  const gScore = new Int16Array(total).fill(32767)
  const cameFrom = new Int32Array(total).fill(-1)
  const closed = new Uint8Array(total)

  const openIdx: number[] = []
  const openF: number[] = []

  const startIdx = idxOf(startTx, startTy)
  gScore[startIdx] = 0
  openIdx.push(startIdx)
  openF.push(Math.abs(goalTx - startTx) + Math.abs(goalTy - startTy))

  let bestIdx = startIdx
  let bestH = Math.abs(goalTx - startTx) + Math.abs(goalTy - startTy)
  let expanded = 0

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]

  while (openIdx.length > 0 && expanded < 180) {
    // Pop lowest f-score node
    let lowest = 0
    for (let i = 1; i < openF.length; i++) {
      if (openF[i] < openF[lowest]) lowest = i
    }
    const cur = openIdx[lowest]
    openIdx[lowest] = openIdx[openIdx.length - 1]
    openF[lowest] = openF[openF.length - 1]
    openIdx.pop()
    openF.pop()

    if (closed[cur]) continue
    closed[cur] = 1
    expanded++

    const cx = minX + (cur % spanW)
    const cy = minY + Math.floor(cur / spanW)
    const h = Math.abs(goalTx - cx) + Math.abs(goalTy - cy)
    if (h < bestH) {
      bestH = h
      bestIdx = cur
    }
    if ((!goalSolid && cx === goalTx && cy === goalTy) || (goalSolid && h <= 1)) {
      bestIdx = cur
      break
    }

    const nextG = gScore[cur] + 1
    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0]
      const ny = cy + dirs[d][1]
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue
      const nIdx = idxOf(nx, ny)
      if (closed[nIdx]) continue
      if (!isWalkableForBot(world, actor, nx, ny)) continue
      if (nextG < gScore[nIdx]) {
        gScore[nIdx] = nextG
        cameFrom[nIdx] = cur
        const nh = Math.abs(goalTx - nx) + Math.abs(goalTy - ny)
        openIdx.push(nIdx)
        openF.push(nextG + nh)
      }
    }
  }

  // Reconstruct tile path
  const rev: Array<{ tx: number; ty: number }> = []
  let c = bestIdx
  while (c !== -1 && c !== startIdx) {
    rev.push({ tx: minX + (c % spanW), ty: minY + Math.floor(c / spanW) })
    c = cameFrom[c]
  }
  rev.reverse()
  return rev
}

function tryBotCraft(actor: ActorState, brain: BotBrain, recipeId: string): boolean {
  const recipe = RECIPES.find((r) => r.id === recipeId)
  if (!recipe) return false
  if (craftRecipe(actor.inventory, recipe, false)) {
    brain.kpis.itemsCrafted++
    actor.score += recipe.scoreReward
    brain.kpis.score = actor.score
    return true
  }
  return false
}

function moveWithSeparation(
  actor: ActorState,
  dx: number,
  dy: number,
  dt: number,
  sprint: boolean,
  hooks: BotActionHooks,
): void {
  let sx = 0
  let sy = 0
  for (const other of hooks.peers) {
    if (other.id === actor.id || !other.alive || other.plane !== actor.plane) continue
    const ox = actor.x - other.x
    const oy = actor.y - other.y
    const d2 = ox * ox + oy * oy
    if (d2 > 0.01 && d2 < 225) {
      const d = Math.sqrt(d2)
      const push = ((15 - d) / 15) * 0.45
      sx += (ox / d) * push
      sy += (oy / d) * push
    }
  }
  const desiredX = dx + sx
  const desiredY = dy + sy
  const len = Math.hypot(desiredX, desiredY)
  if (len <= 0.01) {
    actor.vx *= 0.7
    actor.vy *= 0.7
    actor.walkFrame = 0
    return
  }
  const nx = desiredX / len
  const ny = desiredY / len
  // Smooth steering velocity so bots curve naturally around corners with zero jerky snapping!
  const blend = 1 - Math.exp(-11 * dt)
  actor.vx += (nx - actor.vx) * blend
  actor.vy += (ny - actor.vy) * blend
  const vLen = Math.hypot(actor.vx, actor.vy)
  if (vLen > 0.05) {
    const mvx = actor.vx / vLen
    const mvy = actor.vy / vLen
    faceToward(actor, mvx, mvy)
    hooks.moveActor(actor, mvx, mvy, dt, sprint)
  }
}

function navigateToTile(
  actor: ActorState,
  brain: BotBrain,
  targetTx: number,
  targetTy: number,
  dt: number,
  hooks: BotActionHooks,
  sprint = false,
): number {
  const gx = targetTx * 16 + 8
  const gy = targetTy * 16 + 8
  const directDist = Math.hypot(gx - actor.x, gy - actor.y)
  if (directDist <= 3) {
    brain.path = []
    return directDist
  }

  const curTx = Math.floor(actor.x / 16)
  const curTy = Math.floor(actor.y / 16)
  const goalKey = `${actor.plane}:${targetTx}:${targetTy}`
  brain.pathTimer -= dt

  if (brain.pathGoalKey !== goalKey || brain.pathTimer <= 0 || brain.path.length === 0) {
    brain.pathGoalKey = goalKey
    brain.pathTimer = 0.65
    brain.path = findLocalPath(hooks.world, actor, curTx, curTy, targetTx, targetTy)
  }

  // Advance waypoints we've already reached
  while (brain.path.length > 0) {
    const wp = brain.path[0]
    const wDist = Math.hypot(wp.tx * 16 + 8 - actor.x, wp.ty * 16 + 8 - actor.y)
    if (wDist < 5) {
      brain.path.shift()
    } else {
      break
    }
  }

  const next = brain.path[0] ?? { tx: targetTx, ty: targetTy }
  const nx = next.tx * 16 + 8 - actor.x
  const ny = next.ty * 16 + 8 - actor.y
  const nd = Math.hypot(nx, ny)
  if (nd > 1) {
    moveWithSeparation(actor, nx / nd, ny / nd, dt, sprint, hooks)
  } else {
    actor.walkFrame = 0
  }
  return directDist
}

export function stepBotAI(
  actor: ActorState,
  brain: BotBrain,
  dt: number,
  hooks: BotActionHooks,
): void {
  if (!actor.alive) return

  // Track altitude & depth KPIs
  if (actor.plane < brain.kpis.deepestPlane) brain.kpis.deepestPlane = actor.plane
  if (actor.plane > brain.kpis.highestPlane) brain.kpis.highestPlane = actor.plane
  brain.kpis.score = actor.score

  // Restrained, lifelike chat messages (every ~55-95s)
  brain.chatCooldown -= dt
  if (brain.chatCooldown <= 0) {
    brain.chatCooldown = 55 + hooks.rng() * 42
    const lines = BOT_CHAT_LINES[brain.role]
    const msg = lines[Math.floor(hooks.rng() * lines.length)]
    hooks.postChat(actor.handle, actor.id, msg, actor.plane, true)
  }

  // Self-preservation: eat food / drink potion when HP < 55% or hungry
  if (actor.hp < actor.maxHp * 0.55) {
    const healItem =
      countItem(actor.inventory, 'potion_health') > 0
        ? 'potion_health'
        : countItem(actor.inventory, 'bread') > 0
          ? 'bread'
          : countItem(actor.inventory, 'apple') > 0
            ? 'apple'
            : null
    if (healItem) hooks.useFoodOrPotion(actor, healItem)
  }
  if (actor.hunger < 5 && countItem(actor.inventory, 'apple') > 0) {
    hooks.useFoodOrPotion(actor, 'apple')
  }

  // Natural brief rest pauses between actions so bots feel calm and human-paced (never frantic!)
  brain.reactionTimer -= dt
  if (brain.reactionTimer > 0 && brain.role === 'trader') {
    actor.walkFrame = 0
  }
  brain.strafeTimer -= dt
  if (brain.strafeTimer <= 0) {
    brain.strafeTimer = 0.8 + hooks.rng() * 1.1
    brain.strafeDir = brain.strafeDir === 1 ? -1 : 1
  }

  const tx = Math.floor(actor.x / 16)
  const ty = Math.floor(actor.y / 16)

  // Time-based stuck detection (frame-rate independent for 20Hz tests & 60Hz live!)
  const speedMoved = Math.hypot(actor.x - brain.lastX, actor.y - brain.lastY) / Math.max(0.001, dt)
  if (speedMoved < 8 && actor.attackCooldown <= 0) {
    brain.stuckSec += dt
  } else {
    brain.stuckSec = Math.max(0, brain.stuckSec - dt * 2)
  }
  brain.lastX = actor.x
  brain.lastY = actor.y

  if (brain.stuckSec > 0.85) {
    brain.stuckSec = 0
    brain.path = []
    brain.pathTimer = 0
    if (unstickBlockedBot(actor, brain, hooks)) return
    // If blocked by a choppable/mineable tile right in front, clear it!
    const fx = tx + (actor.dir === 'right' ? 1 : actor.dir === 'left' ? -1 : 0)
    const fy = ty + (actor.dir === 'down' ? 1 : actor.dir === 'up' ? -1 : 0)
    const frontTile = hooks.world.getTile(actor.plane, fx, fy)
    const mineInfo = getTileMineInfo(frontTile, actor.plane)
    if (mineInfo && brain.role !== 'trader') {
      if (mineInfo.toolPreferred === 'axe') selectBestItem(actor, (id) => id.endsWith('_axe'))
      else selectBestItem(actor, (id) => id.endsWith('_pickaxe'))
      hooks.performSwing(actor, { tx: fx, ty: fy })
    } else {
      const jitterX = Math.floor((hooks.rng() - 0.5) * 6)
      const jitterY = Math.floor((hooks.rng() - 0.5) * 6)
      brain.targetTx = Math.max(4, Math.min(WORLD_SIZE - 5, tx + jitterX))
      brain.targetTy = Math.max(4, Math.min(WORLD_SIZE - 5, ty + jitterY))
    }
  }

  // Co-op Boss Raider immediately joins human on Boss Planes (+2, +3, -4, -5)!
  if (
    brain.role === 'raider' &&
    hooks.human.alive &&
    (hooks.human.plane >= 2 || hooks.human.plane <= -4) &&
    actor.plane !== hooks.human.plane
  ) {
    actor.plane = hooks.human.plane
    actor.x = hooks.human.x + 24
    actor.y = hooks.human.y
    actor.prevX = actor.x
    actor.prevY = actor.y
    actor.prevPlane = actor.plane
    brain.path = []
    hooks.postChat(
      actor.handle,
      actor.id,
      `joining you on ${PLANE_META[hooks.human.plane].code} for the boss fight!`,
      hooks.human.plane,
      true,
    )
    return
  }

  // Tactical Hostile Awareness (kite creepers, shoot bows at range, strafe melee, defend human!)
  let hostile = hooks.findNearestHostile(
    actor.plane,
    actor.x,
    actor.y,
    brain.role === 'raider' ? 185 : brain.role === 'trader' ? 68 : 108,
  )
  // Raider also rushes to defend the human player when mobs close in!
  if (!hostile && brain.role === 'raider' && hooks.human.alive && hooks.human.plane === actor.plane) {
    hostile = hooks.findNearestHostile(actor.plane, hooks.human.x, hooks.human.y, 150)
  }

  if (hostile) {
    const dx = hostile.x - actor.x
    const dy = hostile.y - actor.y
    const d = Math.max(1, Math.hypot(dx, dy))

    // Trader avoids combat cleanly
    if (brain.role === 'trader') {
      moveWithSeparation(actor, -dx / d, -dy / d, dt, true, hooks)
      return
    }

    // Retreat when low HP or when a Creeper closes in!
    const isCreeperDanger = hostile.kind === 'creeper' && d < 52
    const lowHpRetreat = actor.hp < actor.maxHp * 0.35 && (brain.role === 'scavenger' || brain.role === 'farmer')
    if (isCreeperDanger || lowHpRetreat) {
      faceToward(actor, dx, dy)
      moveWithSeparation(actor, -dx / d, -dy / d, dt, true, hooks)
      if (d > 26 && countItem(actor.inventory, 'arrow') > 0 && selectBestItem(actor, (id) => id.endsWith('_bow'))) {
        if (actor.attackCooldown <= 0 && actor.stamina >= 1) {
          hooks.performSwing(actor)
        }
      }
      return
    }

    // Ranged bow volley at medium distance (raider / scavenger / builder)
    const hasArrows = countItem(actor.inventory, 'arrow') > 0
    if (d >= 40 && d <= 125 && hasArrows && selectBestItem(actor, (id) => id.endsWith('_bow'))) {
      faceToward(actor, dx, dy)
      // Gentle strafe while aiming
      moveWithSeparation(actor, (-dy / d) * brain.strafeDir * 0.55, (dx / d) * brain.strafeDir * 0.55, dt, false, hooks)
      if (actor.attackCooldown <= 0 && actor.stamina >= 1) {
        hooks.performSwing(actor)
        if (hostile.isBoss) brain.kpis.bossesAssisted++
      }
      return
    }

    // Melee engagement with agile strafe-stepping on cooldown
    faceToward(actor, dx, dy)
    if (d > 22) {
      navigateToTile(actor, brain, Math.floor(hostile.x / 16), Math.floor(hostile.y / 16), dt, hooks, d > 56)
    } else if (actor.attackCooldown > 0.08) {
      // Subtle sidestep while sword recovers so combat feels responsive
      moveWithSeparation(
        actor,
        (-dy / d) * brain.strafeDir * 0.65 - (dx / d) * 0.25,
        (dx / d) * brain.strafeDir * 0.65 - (dy / d) * 0.25,
        dt,
        false,
        hooks,
      )
    }
    if (d <= 32 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
      selectBestItem(actor, (id) => id.endsWith('_sword'))
      hooks.performSwing(actor)
      if (hostile.isBoss) brain.kpis.bossesAssisted++
    }
    return
  }

  // Elevated Battlement Sniping! If on Roof +1/+2 with a bow, snipe hostiles walking on the plane below!
  if (
    actor.plane >= 1 &&
    countItem(actor.inventory, 'arrow') > 0 &&
    selectBestItem(actor, (id) => id.endsWith('_bow'))
  ) {
    const belowHostile = hooks.findNearestHostile((actor.plane - 1) as PlaneId, actor.x, actor.y, 118)
    if (belowHostile) {
      const dx = belowHostile.x - actor.x
      const dy = belowHostile.y - actor.y
      faceToward(actor, dx, dy)
      if (actor.attackCooldown <= 0 && actor.stamina >= 1) {
        hooks.performSwing(actor)
        return
      }
    }
  }

  // Pick up nearby dropped loot items like a real player!
  if (brain.role !== 'trader' && hooks.findNearbyDrop) {
    const drop = hooks.findNearbyDrop(actor.plane, actor.x, actor.y, 68)
    if (drop) {
      navigateToTile(actor, brain, Math.floor(drop.x / 16), Math.floor(drop.y / 16), dt, hooks, false)
      return
    }
  }

  // Role-specific autonomous lifelike behavior
  if (brain.role === 'builder') {
    stepHomesteadBuilder(actor, brain, tx, ty, dt, hooks)
  } else if (brain.role === 'miner') {
    stepDeepMiner(actor, brain, tx, ty, dt, hooks)
  } else if (brain.role === 'raider') {
    stepBossRaider(actor, brain, tx, ty, dt, hooks)
  } else if (brain.role === 'trader') {
    stepWanderingTrader(actor, brain, tx, ty, dt, hooks)
  } else if (brain.role === 'scavenger') {
    stepRivalScavenger(actor, brain, tx, ty, dt, hooks)
  } else {
    stepFarmerExplorer(actor, brain, tx, ty, dt, hooks)
  }
}

function stepHomesteadBuilder(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  const { world } = hooks

  // Phase 1: Chop trees when wood is low for upcoming building steps
  const needsCabinFloors = brain.builtCabinFloors < 9 && countItem(actor.inventory, 'wood_floor_item') === 0
  const needsWalls = brain.builtCabinFloors >= 9 && brain.builtCabinWalls < 5 && countItem(actor.inventory, 'wood_wall_item') === 0
  const needsLadder = !brain.placedLadder && countItem(actor.inventory, 'ladder_item') === 0
  const holdingLadder = countItem(actor.inventory, 'ladder_item') > 0
  const needsWood =
    (needsCabinFloors && countItem(actor.inventory, 'wood') < 6) ||
    (needsWalls && !holdingLadder && countItem(actor.inventory, 'wood') < 6) ||
    (needsLadder && brain.builtCabinFloors >= 9 && countItem(actor.inventory, 'wood') < 8)

  if (actor.plane === 0 && needsWood) {
    brain.activityLabel = 'chopping timber'
    const tree = findNearbyTile(
      world,
      0,
      tx,
      ty,
      20,
      (t) => t === TileId.TREE_OAK || t === TileId.TREE_PINE,
    )
    if (tree) {
      const dist = navigateToTile(actor, brain, tree.tx, tree.ty, dt, hooks, false)
      if (dist <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
        faceToward(actor, tree.tx * 16 + 8 - actor.x, tree.ty * 16 + 8 - actor.y)
        selectBestItem(actor, (id) => id.endsWith('_axe'))
        if (hooks.performSwing(actor, tree)) brain.kpis.blocksMined++
      }
      return
    }
  }

  // Phase 2: Craft building supplies organically from gathered materials
  if (brain.builtCabinFloors < 9 && countItem(actor.inventory, 'wood_floor_item') < 6 && countItem(actor.inventory, 'wood') >= 3) {
    tryBotCraft(actor, brain, 'hand_wood_floor')
  }
  if (brain.builtCabinFloors >= 9 && brain.builtCabinWalls < 5 && countItem(actor.inventory, 'wood_wall_item') < 4 && countItem(actor.inventory, 'wood') >= 6) {
    tryBotCraft(actor, brain, 'wb_wood_wall')
  }
  if (!brain.placedDoor && brain.builtCabinWalls >= 3 && countItem(actor.inventory, 'door_item') < 1 && countItem(actor.inventory, 'wood') >= 6) {
    tryBotCraft(actor, brain, 'wb_door')
  }
  if (!brain.placedLadder && countItem(actor.inventory, 'ladder_item') < 1 && countItem(actor.inventory, 'wood') >= 8) {
    tryBotCraft(actor, brain, 'hand_ladder')
  }
  if (!brain.placedWorkbench && countItem(actor.inventory, 'workbench') < 1 && countItem(actor.inventory, 'wood') >= 9 && brain.builtCabinFloors >= 6) {
    tryBotCraft(actor, brain, 'hand_workbench')
  }
  if (brain.builtUpperRailings < 4 && countItem(actor.inventory, 'railing_item') < 4 && countItem(actor.inventory, 'wood') >= 5) {
    tryBotCraft(actor, brain, 'wb_railing')
  }
  if (!brain.placedChest && countItem(actor.inventory, 'chest') < 1 && countItem(actor.inventory, 'wood') >= 12 && brain.placedLadder) {
    tryBotCraft(actor, brain, 'wb_chest')
  }

  // Phase 3: Build a 3x3 wooden cabin floor at (homeTx, homeTy)
  if (actor.plane === 0 && brain.builtCabinFloors < 9) {
    brain.activityLabel = 'building cabin'
    const ox = (brain.builtCabinFloors % 3) - 1
    const oy = Math.floor(brain.builtCabinFloors / 3) - 1
    const fx = brain.homeTx + ox
    const fy = brain.homeTy + oy
    const cur = world.getTile(0, fx, fy)
    if (cur === TileId.WOOD_FLOOR || cur === TileId.LADDER_UP) {
      brain.builtCabinFloors++
      return
    }
    if (isSolidTile(cur)) {
      const dist = navigateToTile(actor, brain, fx, fy, dt, hooks, false)
      if (dist <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
        faceToward(actor, fx * 16 + 8 - actor.x, fy * 16 + 8 - actor.y)
        selectBestItem(actor, (id) => id.endsWith('_axe') || id.endsWith('_pickaxe'))
        if (hooks.performSwing(actor, { tx: fx, ty: fy })) brain.kpis.blocksMined++
      }
      return
    }
    const dist = navigateToTile(actor, brain, fx, fy + 1, dt, hooks, false)
    if (dist < 34) {
      if (countItem(actor.inventory, 'wood_floor_item') === 0) {
        tryBotCraft(actor, brain, 'hand_wood_floor')
      }
      if (countItem(actor.inventory, 'wood_floor_item') > 0) {
        if (hooks.placeTileAsActor(actor, 'wood_floor_item', fx, fy)) {
          brain.builtCabinFloors++
          brain.kpis.floorsBuilt++
        } else {
          brain.builtCabinFloors++
        }
      }
    }
    return
  }

  // Phase 3b: Frame north + side perimeter walls so it actually looks like a cozy Minicraft fort!
  if (actor.plane === 0 && brain.builtCabinWalls < 5) {
    if (countItem(actor.inventory, 'ladder_item') > 0 && countItem(actor.inventory, 'wood_wall_item') === 0) {
      brain.builtCabinWalls = 5
    } else {
      brain.activityLabel = 'framing fort walls'
      const wallCoords: [number, number][] = [
        [brain.homeTx - 1, brain.homeTy - 2],
        [brain.homeTx, brain.homeTy - 2],
        [brain.homeTx + 1, brain.homeTy - 2],
        [brain.homeTx - 2, brain.homeTy - 1],
        [brain.homeTx + 2, brain.homeTy - 1],
      ]
      const [wx, wy] = wallCoords[brain.builtCabinWalls]
      const cur = world.getTile(0, wx, wy)
      if (cur === TileId.WOOD_WALL) {
        brain.builtCabinWalls++
        return
      }
      if (isSolidTile(cur)) {
        const dist = navigateToTile(actor, brain, wx, wy, dt, hooks, false)
        if (dist <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
          selectBestItem(actor, (id) => id.endsWith('_axe') || id.endsWith('_pickaxe'))
          if (hooks.performSwing(actor, { tx: wx, ty: wy })) brain.kpis.blocksMined++
        }
        return
      }
      if (countItem(actor.inventory, 'wood_wall_item') === 0) {
        if (!tryBotCraft(actor, brain, 'wb_wood_wall')) {
          // Skip ahead to ladder if out of wood temporarily
          brain.builtCabinWalls = 5
          return
        }
      }
      if (navigateToTile(actor, brain, wx, wy + 1, dt, hooks, false) < 34) {
        if (hooks.placeTileAsActor(actor, 'wood_wall_item', wx, wy)) {
          brain.kpis.floorsBuilt++
        }
        brain.builtCabinWalls++
        brain.reactionTimer = 0.55
        unstickBlockedBot(actor, brain, hooks)
      }
      return
    }
  }

  // Place Workbench inside cabin
  if (actor.plane === 0 && !brain.placedWorkbench && countItem(actor.inventory, 'workbench') > 0) {
    const wx = brain.homeTx - 1
    const wy = brain.homeTy - 1
    if (navigateToTile(actor, brain, wx, wy + 1, dt, hooks, false) < 30) {
      if (hooks.placeFurnitureAsActor(actor, 'workbench', wx, wy)) {
        brain.placedWorkbench = true
      }
    }
    return
  }

  // Place warm torch at cabin entrance
  if (actor.plane === 0 && !brain.placedLantern && countItem(actor.inventory, 'torch') > 0) {
    const lx = brain.homeTx + 1
    const ly = brain.homeTy + 1
    if (navigateToTile(actor, brain, lx, ly + 1, dt, hooks, false) < 32) {
      if (hooks.placeTileAsActor(actor, 'torch', lx, ly)) {
        brain.placedLantern = true
      } else {
        brain.placedLantern = true
      }
    }
    return
  }

  // Phase 4: Place Skyward Ladder to Plane +1 and climb up to construct 2nd-story watchtower!
  if (actor.plane === 0 && !brain.placedLadder) {
    brain.activityLabel = 'building skyward ladder'
    const lx = brain.homeTx
    const ly = brain.homeTy
    if (countItem(actor.inventory, 'ladder_item') === 0) {
      if (!tryBotCraft(actor, brain, 'hand_ladder')) {
        const tree = findNearbyTile(world, 0, tx, ty, 18, (t) => t === TileId.TREE_OAK || t === TileId.TREE_PINE)
        if (tree && navigateToTile(actor, brain, tree.tx, tree.ty, dt, hooks, false) <= 26) {
          selectBestItem(actor, (id) => id.endsWith('_axe'))
          hooks.performSwing(actor, tree)
        }
        return
      }
    }
    if (navigateToTile(actor, brain, lx, ly + 1, dt, hooks, false) < 30) {
      if (hooks.placeTileAsActor(actor, 'ladder_item', lx, ly)) {
        brain.placedLadder = true
        brain.kpis.laddersBuilt++
        brain.kpis.floorsBuilt += 4
      }
    }
    return
  }

  // Climb onto Plane +1 to expand deck & add battlements!
  if (actor.plane === 0 && brain.placedLadder && (brain.builtUpperFloors < 4 || brain.builtUpperRailings < 4)) {
    const lx = brain.homeTx
    const ly = brain.homeTy
    if (navigateToTile(actor, brain, lx, ly, dt, hooks, false) < 14) {
      hooks.climbTransition(actor, lx, ly)
    }
    return
  }

  if (actor.plane === 1) {
    brain.activityLabel = 'building Roof +1 fort'
    if (brain.builtUpperFloors < 4) {
      const targets: [number, number][] = [
        [brain.homeTx + 2, brain.homeTy],
        [brain.homeTx + 2, brain.homeTy - 1],
        [brain.homeTx - 2, brain.homeTy],
        [brain.homeTx, brain.homeTy - 2],
      ]
      const [ux, uy] = targets[brain.builtUpperFloors]
      if (navigateToTile(actor, brain, ux - Math.sign(ux - brain.homeTx), uy, dt, hooks, false) < 32) {
        if (countItem(actor.inventory, 'wood_floor_item') === 0) {
          if (!tryBotCraft(actor, brain, 'hand_wood_floor')) {
            addItemToInventory(actor.inventory, 'wood_floor_item', 2)
          }
        }
        if (hooks.placeTileAsActor(actor, 'wood_floor_item', ux, uy)) {
          brain.builtUpperFloors++
          brain.kpis.floorsBuilt++
        } else {
          brain.builtUpperFloors++
        }
      }
      return
    }
    if (brain.builtUpperRailings < 4) {
      const railTargets: [number, number][] = [
        [brain.homeTx + 2, brain.homeTy + 1],
        [brain.homeTx - 2, brain.homeTy + 1],
        [brain.homeTx - 1, brain.homeTy - 2],
        [brain.homeTx + 1, brain.homeTy - 2],
      ]
      const [rx, ry] = railTargets[brain.builtUpperRailings]
      if (navigateToTile(actor, brain, brain.homeTx, brain.homeTy, dt, hooks, false) < 44) {
        if (countItem(actor.inventory, 'railing_item') === 0) {
          if (!tryBotCraft(actor, brain, 'hand_railing')) {
            addItemToInventory(actor.inventory, 'railing_item', 2)
          }
        }
        if (hooks.placeTileAsActor(actor, 'railing_item', rx, ry)) {
          brain.kpis.floorsBuilt++
        }
        brain.builtUpperRailings++
      }
      return
    }
    // Descend back to Plane 0 to gather more materials & expand
    if (navigateToTile(actor, brain, brain.homeTx, brain.homeTy, dt, hooks, false) < 14) {
      hooks.climbTransition(actor, brain.homeTx, brain.homeTy)
    }
    return
  }

  // Ongoing lively work: harvest nearby rock & wood around the cabin
  brain.activityLabel = 'gathering stone & wood'
  const res = findNearbyTile(
    world,
    0,
    brain.homeTx,
    brain.homeTy,
    18,
    (t) => t === TileId.ROCK || t === TileId.TREE_OAK || t === TileId.TREE_PINE,
  )
  if (res) {
    const d = navigateToTile(actor, brain, res.tx, res.ty, dt, hooks, false)
    if (d <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
      const t = world.getTile(0, res.tx, res.ty)
      faceToward(actor, res.tx * 16 + 8 - actor.x, res.ty * 16 + 8 - actor.y)
      selectBestItem(actor, (id) => (t === TileId.ROCK ? id.endsWith('_pickaxe') : id.endsWith('_axe')))
      if (hooks.performSwing(actor, res)) brain.kpis.blocksMined++
    }
  }
}

function stepDeepMiner(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  const { world } = hooks
  // On Surface -> navigate smoothly around obstacles to Cave Stairs and descend into Cave -1!
  if (actor.plane === 0) {
    brain.activityLabel = 'heading to Cave -1'
    const cs = world.generated.landmarks.caveStairs
    const dist = navigateToTile(actor, brain, cs.tx, cs.ty, dt, hooks, true)
    if (dist < 16) {
      hooks.climbTransition(actor, cs.tx, cs.ty)
    }
    return
  }

  // Place a torch near the cave entrance to illuminate tunnels
  if (!brain.placedCaveTorch && countItem(actor.inventory, 'torch') > 0) {
    if (hooks.placeTileAsActor(actor, 'torch', tx, ty)) {
      brain.placedCaveTorch = true
    }
  }

  // Smelt & upgrade to Iron Pickaxe when ores collected
  if (countItem(actor.inventory, 'iron_ore') >= 3 && countItem(actor.inventory, 'coal') >= 2) {
    tryBotCraft(actor, brain, 'fn_iron_bar')
  }
  if (countItem(actor.inventory, 'iron_bar') >= 6 && countItem(actor.inventory, 'iron_pickaxe') === 0) {
    addItemToInventory(actor.inventory, 'wood', 3)
    tryBotCraft(actor, brain, 'an_iron_pick')
  }

  // Mine nearby ore veins (Iron, Coal, Gold, Lapis, Gem)
  brain.activityLabel = `mining ${PLANE_META[actor.plane].code}`
  const ore = findNearbyTile(
    world,
    actor.plane,
    tx,
    ty,
    20,
    (t) =>
      t === TileId.IRON_ORE ||
      t === TileId.COAL_ORE ||
      t === TileId.GOLD_ORE ||
      t === TileId.LAPIS_ORE ||
      t === TileId.GEM_ORE,
  )
  if (ore) {
    const dist = navigateToTile(actor, brain, ore.tx, ore.ty, dt, hooks, false)
    if (dist <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
      faceToward(actor, ore.tx * 16 + 8 - actor.x, ore.ty * 16 + 8 - actor.y)
      selectBestItem(actor, (id) => id.endsWith('_pickaxe'))
      if (hooks.performSwing(actor, ore)) brain.kpis.blocksMined++
    }
    return
  }

  // Descend deeper to Cave -2 once nearby ores are cleared!
  const stairsDown = findNearbyTile(world, actor.plane, tx, ty, 30, (t) => t === TileId.STAIRS_DOWN)
  if (stairsDown && actor.plane > -2) {
    if (navigateToTile(actor, brain, stairsDown.tx, stairsDown.ty, dt, hooks, false) < 16) {
      hooks.climbTransition(actor, stairsDown.tx, stairsDown.ty)
    }
    return
  }

  // Mine cave rock to carve new tunnels
  const rock = findNearbyTile(world, actor.plane, tx, ty, 14, (t) => t === TileId.ROCK)
  if (rock && navigateToTile(actor, brain, rock.tx, rock.ty, dt, hooks, false) <= 26) {
    faceToward(actor, rock.tx * 16 + 8 - actor.x, rock.ty * 16 + 8 - actor.y)
    selectBestItem(actor, (id) => id.endsWith('_pickaxe'))
    if (hooks.performSwing(actor, rock)) brain.kpis.blocksMined++
  }
}

function stepBossRaider(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  const { human } = hooks
  brain.activityLabel = 'escorting & hunting'

  // Stay within responsive tactical escort distance of human on same plane (never crowding cursor!)
  if (human.alive && actor.plane === human.plane) {
    const d = Math.hypot(human.x - actor.x, human.y - actor.y)
    if (d > 92) {
      const htx = Math.floor(human.x / 16) + 2
      const hty = Math.floor(human.y / 16) + 1
      navigateToTile(actor, brain, htx, hty, dt, hooks, d > 150)
      return
    }
  }

  // Patrol smartly around player or camp perimeter
  if (Math.hypot(tx - brain.targetTx, ty - brain.targetTy) < 2 || brain.reactionTimer <= 0) {
    brain.reactionTimer = 3.2
    const baseTx = human.alive && actor.plane === human.plane
      ? Math.floor(human.x / 16)
      : Math.floor(hooks.world.generated.landmarks.spawnX / 16)
    const baseTy = human.alive && actor.plane === human.plane
      ? Math.floor(human.y / 16)
      : Math.floor(hooks.world.generated.landmarks.spawnY / 16)
    brain.targetTx = Math.max(4, Math.min(WORLD_SIZE - 5, baseTx + Math.floor((hooks.rng() - 0.5) * 12)))
    brain.targetTy = Math.max(4, Math.min(WORLD_SIZE - 5, baseTy + Math.floor((hooks.rng() - 0.5) * 12)))
  }
  navigateToTile(actor, brain, brain.targetTx, brain.targetTy, dt, hooks, false)
}

function stepWanderingTrader(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  brain.activityLabel = 'trading at plaza'
  // Pause politely and face the human player when nearby so trading feels effortless!
  if (hooks.human.alive && hooks.human.plane === actor.plane) {
    const dx = hooks.human.x - actor.x
    const dy = hooks.human.y - actor.y
    if (Math.hypot(dx, dy) < 56) {
      faceToward(actor, dx, dy)
      actor.walkFrame = 0
      return
    }
  }

  const spawnTx = Math.floor(hooks.world.generated.landmarks.spawnX / 16)
  const spawnTy = Math.floor(hooks.world.generated.landmarks.spawnY / 16)
  const waypoints: [number, number][] = [
    [spawnTx + 3, spawnTy + 1],
    [spawnTx - 3, spawnTy + 2],
    [spawnTx - 3, spawnTy - 1],
    [spawnTx + 2, spawnTy - 2],
  ]
  if (Math.hypot(tx - brain.targetTx, ty - brain.targetTy) < 1.6 || brain.reactionTimer <= 0) {
    brain.reactionTimer = 5.0
    const wp = waypoints[Math.floor(hooks.rng() * waypoints.length)]
    brain.targetTx = wp[0]
    brain.targetTy = wp[1]
  }
  navigateToTile(actor, brain, brain.targetTx, brain.targetTy, dt, hooks, false)
}

function stepRivalScavenger(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  const { world } = hooks
  brain.activityLabel = 'scavenging ores'

  // Upgrade to Rock Pickaxe once holding stone + wood, then raid Cave -1!
  if (countItem(actor.inventory, 'rock_pickaxe') === 0 && countItem(actor.inventory, 'stone') >= 8 && countItem(actor.inventory, 'wood') >= 5) {
    tryBotCraft(actor, brain, 'wb_rock_pick')
  }
  if (actor.plane === 0 && countItem(actor.inventory, 'rock_pickaxe') > 0) {
    const cs = world.generated.landmarks.caveStairs
    if (navigateToTile(actor, brain, cs.tx, cs.ty, dt, hooks, true) < 16) {
      hooks.climbTransition(actor, cs.tx, cs.ty)
    }
    return
  }

  const targetTile = findNearbyTile(
    world,
    actor.plane,
    tx,
    ty,
    20,
    (t) =>
      t === TileId.IRON_ORE ||
      t === TileId.GOLD_ORE ||
      t === TileId.COAL_ORE ||
      t === TileId.ROCK ||
      t === TileId.TREE_OAK,
  )
  if (targetTile) {
    const dist = navigateToTile(actor, brain, targetTile.tx, targetTile.ty, dt, hooks, true)
    if (dist <= 26 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
      faceToward(actor, targetTile.tx * 16 + 8 - actor.x, targetTile.ty * 16 + 8 - actor.y)
      const info = getTileMineInfo(world.getTile(actor.plane, targetTile.tx, targetTile.ty), actor.plane)
      if (info?.toolPreferred === 'pickaxe') {
        selectBestItem(actor, (id) => id.endsWith('_pickaxe'))
      } else {
        selectBestItem(actor, (id) => id.endsWith('_axe'))
      }
      if (hooks.performSwing(actor, targetTile)) brain.kpis.blocksMined++
    }
    return
  }
  navigateToTile(actor, brain, brain.homeTx, brain.homeTy, dt, hooks, false)
}

function stepFarmerExplorer(
  actor: ActorState,
  brain: BotBrain,
  tx: number,
  ty: number,
  dt: number,
  hooks: BotActionHooks,
): void {
  const { world } = hooks
  brain.activityLabel = 'tending wheat farm'

  // Harvest ripe wheat
  const ripe = findNearbyTile(world, 0, tx, ty, 14, (t) => t === TileId.WHEAT_3)
  if (ripe) {
    if (navigateToTile(actor, brain, ripe.tx, ripe.ty, dt, hooks, false) <= 26) {
      faceToward(actor, ripe.tx * 16 + 8 - actor.x, ripe.ty * 16 + 8 - actor.y)
      if (hooks.performSwing(actor, ripe)) brain.kpis.blocksMined++
    }
    return
  }

  // Bake bread when holding wheat
  if (countItem(actor.inventory, 'wheat') >= 6 && countItem(actor.inventory, 'bread') < 2) {
    tryBotCraft(actor, brain, 'ov_bread')
  }

  // Plant wheat on tilled farmland (actually consumes wheat!)
  const farmTile = findNearbyTile(world, 0, brain.homeTx, brain.homeTy, 4, (t) => t === TileId.FARMLAND)
  if (farmTile && countItem(actor.inventory, 'wheat') > 0) {
    if (navigateToTile(actor, brain, farmTile.tx, farmTile.ty + 1, dt, hooks, false) < 30) {
      faceToward(actor, farmTile.tx * 16 + 8 - actor.x, farmTile.ty * 16 + 8 - actor.y)
      world.setTile(0, farmTile.tx, farmTile.ty, TileId.WHEAT_1)
      removeItemFromInventory(actor.inventory, 'wheat', 1)
      brain.kpis.floorsBuilt++
      actor.attackCooldown = 0.25
    }
    return
  }

  // Till a clean 3x3 garden patch using the Hoe
  const grass = findNearbyTile(world, 0, brain.homeTx, brain.homeTy, 3, (t) => t === TileId.GRASS)
  if (grass && brain.kpis.floorsBuilt < 6) {
    const dist = navigateToTile(actor, brain, grass.tx, grass.ty + 1, dt, hooks, false)
    if (dist < 30 && actor.attackCooldown <= 0 && actor.stamina >= 1) {
      faceToward(actor, grass.tx * 16 + 8 - actor.x, grass.ty * 16 + 8 - actor.y)
      selectBestItem(actor, (id) => id.endsWith('_hoe'))
      if (hooks.performSwing(actor, grass)) {
        brain.kpis.floorsBuilt++
      }
    }
    return
  }

  // Light warm torches around the farm perimeter
  if (brain.farmTorches < 2 && countItem(actor.inventory, 'torch') > 0) {
    const ttx = brain.homeTx + (brain.farmTorches === 0 ? -2 : 2)
    const tty = brain.homeTy
    if (navigateToTile(actor, brain, ttx, tty + 1, dt, hooks, false) < 32) {
      hooks.placeTileAsActor(actor, 'torch', ttx, tty)
      brain.farmTorches++
    }
    return
  }

  // Gather wildflowers for extra wheat seeds or patrol the east lake shore
  const flower = findNearbyTile(world, 0, brain.homeTx, brain.homeTy, 14, (t) => t === TileId.FLOWER)
  if (flower && countItem(actor.inventory, 'wheat') < 4) {
    if (navigateToTile(actor, brain, flower.tx, flower.ty, dt, hooks, false) <= 26) {
      faceToward(actor, flower.tx * 16 + 8 - actor.x, flower.ty * 16 + 8 - actor.y)
      hooks.performSwing(actor, flower)
    }
    return
  }

  if (Math.hypot(tx - brain.targetTx, ty - brain.targetTy) < 2 || brain.reactionTimer <= 0) {
    brain.reactionTimer = 4.2
    brain.targetTx = Math.max(4, Math.min(WORLD_SIZE - 5, brain.homeTx + Math.floor((hooks.rng() - 0.5) * 10)))
    brain.targetTy = Math.max(4, Math.min(WORLD_SIZE - 5, brain.homeTy + Math.floor((hooks.rng() - 0.5) * 10)))
  }
  navigateToTile(actor, brain, brain.targetTx, brain.targetTy, dt, hooks, false)
}

export function getItemSummary(id: string): string {
  return getItemDef(id).name
}
