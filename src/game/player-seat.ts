// One human's place in a world: their body plus everything that belongs to them alone.

import { createInitialQuests } from './quests'
import { addItemToInventory } from './recipes'
import type {
  ActorState,
  GameMode,
  HumanTelemetryProfile,
  InventoryItem,
  QuestChapter,
} from './types'

export const SCORE_RUSH_DURATION_SEC = 600

export interface PlayerIdentity {
  id: string
  handle: string
  displayName: string
}

export interface PlayerSeat {
  actor: ActorState
  quests: QuestChapter[]
  telemetry: HumanTelemetryProfile
  /** Whole days this player has lived in this world. */
  day: number
  /** Seconds this player has played in this world, across sessions. */
  playSec: number
  scoreRushRemainingSec: number
  scoreRushDone: boolean
  /** The score when the timer ran out; playing on does not change it. */
  scoreRushFinalScore: number
  /** Connection lost: the world ignores the body until the player is back. */
  away: boolean
  /** When the last "Low stamina" popup was shown (ms). */
  lowStaminaShownAt: number
}

const TUTORIAL_KIT: readonly InventoryItem[] = [
  { id: 'wood_axe', count: 1, durability: 60, maxDurability: 60 },
  { id: 'wood_pickaxe', count: 1, durability: 60, maxDurability: 60 },
  { id: 'apple', count: 3 },
]

const STARTER_KIT: readonly InventoryItem[] = [
  { id: 'wood_sword', count: 1, durability: 45, maxDurability: 45 },
  { id: 'wood_pickaxe', count: 1, durability: 45, maxDurability: 45 },
  { id: 'wood_axe', count: 1, durability: 45, maxDurability: 45 },
  { id: 'apple', count: 4 },
  { id: 'lantern', count: 1 },
  { id: 'wood_bow', count: 1, durability: 45, maxDurability: 45 },
  { id: 'arrow', count: 16 },
  { id: 'power_glove', count: 1 },
]

const CREATIVE_EXTRAS: ReadonlyArray<[string, number]> = [
  ['starsteel_pickaxe', 1],
  ['starsteel_sword', 1],
  ['wood_floor_item', 20],
  ['wood_wall_item', 20],
  ['ladder_item', 4],
  ['railing_item', 20],
  ['boat_item', 2],
]

function startingInventory(mode: GameMode): InventoryItem[] {
  const kit = mode === 'tutorial' ? TUTORIAL_KIT : STARTER_KIT
  const inventory = kit.map((item) => ({ ...item }))
  if (mode === 'creative') {
    for (const [id, count] of CREATIVE_EXTRAS) addItemToInventory(inventory, id, count)
  }
  return inventory
}

function createHumanActor(
  identity: PlayerIdentity,
  mode: GameMode,
  spawn: { x: number; y: number },
): ActorState {
  return {
    ...identity,
    isBot: false,
    plane: 0,
    x: spawn.x,
    y: spawn.y,
    prevX: spawn.x,
    prevY: spawn.y,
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
    regenTick: 0,
    score: 0,
    level: 1,
    xp: 0,
    armor: null,
    tunicColor: '#4e6e3a',
    hairColor: '#3d2415',
    inBoat: false,
    swimming: false,
    carryingFurniture: null,
    inventory: startingInventory(mode),
    hotbarIndex: 0,
    spawnPlane: 0,
    spawnX: spawn.x,
    spawnY: spawn.y,
    hurtTimer: 0,
    swingTimer: 0,
    attackCooldown: 0,
    unstuckCooldown: 0,
    animTimer: 0,
    walkFrame: 0,
    buffs: { speedUntil: 0, lightUntil: 0, lavaResistUntil: 0, strengthUntil: 0 },
    alive: true,
    respawnTimer: 0,
  }
}

function createTelemetry(): HumanTelemetryProfile {
  return {
    startedAt: Date.now(),
    timeToWorkbenchSec: null,
    deepestPlaneReached: 0,
    highestPlaneReached: 0,
    laddersBuilt: 0,
    tilesMined: 0,
    tilesPlaced: 0,
    distanceMoved: 0,
    openedCraft: false,
    itemsCrafted: 0,
    swings: 0,
    hitsLanded: 0,
    bossesSlain: [],
    causeOfDeath: null,
    chaptersCompleted: 0,
  }
}

export function createPlayerSeat(
  identity: PlayerIdentity,
  mode: GameMode,
  spawn: { x: number; y: number },
): PlayerSeat {
  return {
    actor: createHumanActor(identity, mode, spawn),
    quests: createInitialQuests(),
    telemetry: createTelemetry(),
    day: 0,
    playSec: 0,
    scoreRushRemainingSec: SCORE_RUSH_DURATION_SEC,
    scoreRushDone: false,
    scoreRushFinalScore: 0,
    away: false,
    lowStaminaShownAt: 0,
  }
}
