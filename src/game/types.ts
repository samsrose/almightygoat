export type PlaneId = -5 | -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3

export const PLANES: readonly PlaneId[] = [-5, -4, -3, -2, -1, 0, 1, 2, 3]
export const WORLD_SIZE = 128
export const CHUNK_SIZE = 16
export const CHUNKS_PER_AXIS = WORLD_SIZE / CHUNK_SIZE
export const TILE_SIZE = 16
/** Unstuck can be used once every 10 minutes. */
export const UNSTUCK_COOLDOWN_SEC = 10 * 60

export function formatPlaneLabel(plane: PlaneId): string {
  if (plane === 0) return 'Surface 0'
  if (plane === 1) return 'Roof +1'
  if (plane === 2) return 'Sky +2'
  if (plane === 3) return 'Citadel +3'
  if (plane === -4) return 'Dungeon -4'
  if (plane === -5) return 'Abyss -5'
  return `Cave ${plane}`
}

export interface PlaneMeta {
  id: PlaneId
  code: string
  name: string
  /** 0 = daylight cycle on surface/sky, 0.72..0.96 = dark caves requiring torches/lanterns */
  baseDarkness: number
  ambientTint: string
  music: 'sky' | 'overworld' | 'cave' | 'boss'
  hasVoidPeek: boolean
}

export const PLANE_META: Record<PlaneId, PlaneMeta> = {
  3: {
    id: 3,
    code: 'SKY +3',
    name: 'Upper Sky Citadel',
    baseDarkness: 0,
    ambientTint: '#1a2f4a',
    music: 'sky',
    hasVoidPeek: true,
  },
  2: {
    id: 2,
    code: 'SKY +2',
    name: 'Sky Islands',
    baseDarkness: 0,
    ambientTint: '#25446b',
    music: 'sky',
    hasVoidPeek: true,
  },
  1: {
    id: 1,
    code: 'ROOF +1',
    name: 'Upper Deck',
    baseDarkness: 0,
    ambientTint: '#1b2b34',
    music: 'overworld',
    hasVoidPeek: true,
  },
  0: {
    id: 0,
    code: 'SURFACE 0',
    name: 'Overworld',
    baseDarkness: 0,
    ambientTint: '#0d1522',
    music: 'overworld',
    hasVoidPeek: false,
  },
  [-1]: {
    id: -1,
    code: 'CAVE -1',
    name: 'Iron Caves',
    baseDarkness: 0.78,
    ambientTint: '#080b12',
    music: 'cave',
    hasVoidPeek: false,
  },
  [-2]: {
    id: -2,
    code: 'CAVE -2',
    name: 'Gold & Gems Caverns',
    baseDarkness: 0.86,
    ambientTint: '#070910',
    music: 'cave',
    hasVoidPeek: false,
  },
  [-3]: {
    id: -3,
    code: 'DEPTHS -3',
    name: 'Gem & Lava Depths',
    baseDarkness: 0.9,
    ambientTint: '#110708',
    music: 'cave',
    hasVoidPeek: false,
  },
  [-4]: {
    id: -4,
    code: 'DUNGEON -4',
    name: 'Obsidian Dungeon',
    baseDarkness: 0.92,
    ambientTint: '#0f0618',
    music: 'boss',
    hasVoidPeek: false,
  },
  [-5]: {
    id: -5,
    code: 'ABYSS -5',
    name: 'Abyssal Core',
    baseDarkness: 0.94,
    ambientTint: '#160506',
    music: 'boss',
    hasVoidPeek: false,
  },
}

export const enum TileId {
  VOID = 0,
  GRASS = 1,
  SAND = 2,
  WATER = 3,
  DEEP_WATER = 4,
  DIRT = 5,
  FARMLAND = 6,
  WHEAT_1 = 7,
  WHEAT_2 = 8,
  WHEAT_3 = 9,
  ROCK = 10,
  HARD_ROCK = 11,
  TREE_OAK = 12,
  TREE_PINE = 13,
  CACTUS = 14,
  FLOWER = 15,
  PATH = 16,
  SWAMP = 17,
  SNOW = 18,
  CLOUD = 19,
  CLOUD_WALL = 20,
  THUNDER_CRYSTAL = 21,
  CAVE_FLOOR = 22,
  COAL_ORE = 23,
  IRON_ORE = 24,
  GOLD_ORE = 25,
  LAPIS_ORE = 26,
  GEM_ORE = 27,
  LAVA = 28,
  DUNGEON_FLOOR = 29,
  DUNGEON_WALL = 30,
  OBSIDIAN_ORE = 31,
  MYTHRIL_ORE = 32,
  STARSTEEL_ORE = 33,
  ABYSS_FLOOR = 34,
  WOOD_FLOOR = 35,
  STONE_FLOOR = 36,
  OBSIDIAN_FLOOR = 37,
  WOOD_WALL = 38,
  STONE_WALL = 39,
  OBSIDIAN_WALL = 40,
  RAILING = 41,
  SCAFFOLD = 42,
  BRIDGE = 43,
  DOOR_CLOSED = 44,
  DOOR_OPEN = 45,
  STAIRS_DOWN = 46,
  STAIRS_UP = 47,
  LADDER_UP = 48,
  LADDER_DOWN = 49,
  TORCH_TILE = 50,
}

export type Direction = 'up' | 'down' | 'left' | 'right'

export type ToolTier =
  | 'wood'
  | 'rock'
  | 'iron'
  | 'gold'
  | 'gem'
  | 'obsidian'
  | 'starsteel'

export type ToolKind =
  | 'sword'
  | 'pickaxe'
  | 'axe'
  | 'shovel'
  | 'hoe'
  | 'bow'
  | 'glove'
  | 'fishing_rod'
  | 'grapple_ladder'

export type ArmorTier =
  | 'leather'
  | 'snake'
  | 'iron'
  | 'gold'
  | 'gem'
  | 'obsidian'

export type StationType =
  | 'hand'
  | 'workbench'
  | 'furnace'
  | 'oven'
  | 'anvil'
  | 'enchanter'
  | 'loom'

export type FurnitureType =
  | 'workbench'
  | 'furnace'
  | 'oven'
  | 'anvil'
  | 'enchanter'
  | 'loom'
  | 'chest'
  | 'lantern'
  | 'bed'
  | 'turret'
  | 'spawner'

export type ItemCategory =
  | 'tool'
  | 'resource'
  | 'tile'
  | 'furniture'
  | 'food'
  | 'armor'
  | 'potion'

export interface InventoryItem {
  id: string
  count: number
  durability?: number
  maxDurability?: number
}

export interface FurnitureEntity {
  id: string
  type: FurnitureType
  plane: PlaneId
  tx: number
  ty: number
  ownerId?: string
  locked?: boolean
  chestItems?: InventoryItem[]
  hp: number
  maxHp: number
  cooldown?: number
}

export type MobKind =
  | 'zombie'
  | 'slime'
  | 'skeleton'
  | 'snake'
  | 'knight'
  | 'sheep'
  | 'cow'
  | 'pig'

export type BossKind =
  | 'air_wizard'
  | 'obsidian_knight'
  | 'magma_wyrm'
  | 'frost_titan'

export interface MobEntity {
  id: string
  kind: MobKind
  plane: PlaneId
  x: number
  y: number
  prevX?: number
  prevY?: number
  prevPlane?: PlaneId
  vx: number
  vy: number
  dir: Direction
  hp: number
  maxHp: number
  level: number
  hostile: boolean
  hurtTimer: number
  attackCooldown: number
  aiTimer: number
  moveDirX: number
  moveDirY: number
  animFrame: number
  tamedBy?: string
}

export interface BossSegment {
  x: number
  y: number
}

export interface BossEntity {
  id: string
  kind: BossKind
  name: string
  plane: PlaneId
  x: number
  y: number
  prevX?: number
  prevY?: number
  prevPlane?: PlaneId
  vx: number
  vy: number
  dir: Direction
  hp: number
  maxHp: number
  phase: 1 | 2 | 3
  state: 'idle' | 'charge' | 'volley' | 'slam' | 'summon' | 'tunnel' | 'stunned'
  stateTimer: number
  attackCooldown: number
  hurtTimer: number
  dashTargetX: number
  dashTargetY: number
  segments: BossSegment[]
  defeated: boolean
  /** Seconds until a beaten boss returns, in worlds where bosses do. */
  respawnTimer?: number
  spawnX: number
  spawnY: number
}

export interface ProjectileEntity {
  id: string
  kind: 'arrow' | 'wind_spark' | 'lava_orb' | 'frost_shard' | 'turret_bolt'
  ownerId: string
  ownerTeam: 'player' | 'mob' | 'rival'
  plane: PlaneId
  /** True when fired from an elevated plane (e.g. +1) down onto plane - 1 */
  targetPlane: PlaneId
  x: number
  y: number
  prevX?: number
  prevY?: number
  vx: number
  vy: number
  damage: number
  life: number
  color: string
}

export interface DroppedItem {
  id: string
  plane: PlaneId
  x: number
  y: number
  prevX?: number
  prevY?: number
  vx: number
  vy: number
  itemId: string
  count: number
  life: number
}

export interface Particle {
  plane: PlaneId
  x: number
  y: number
  vx: number
  vy: number
  color: string
  size: number
  life: number
  maxLife: number
  text?: string
}

export interface SlashArc {
  plane: PlaneId
  x: number
  y: number
  dir: Direction
  color: string
  life: number
  maxLife: number
}

export interface ActiveBuffs {
  speedUntil: number
  lightUntil: number
  lavaResistUntil: number
  strengthUntil: number
}

export interface ActorState {
  id: string
  handle: string
  displayName: string
  isBot: boolean
  botRole?: BotRole
  plane: PlaneId
  x: number
  y: number
  prevX?: number
  prevY?: number
  prevPlane?: PlaneId
  vx: number
  vy: number
  dir: Direction
  hp: number
  maxHp: number
  stamina: number
  maxStamina: number
  staminaRegenDelay: number
  hunger: number
  maxHunger: number
  hungerTick: number
  /** Seconds toward the next 0.5 HP regen tick while the hunger bar is full. */
  regenTick: number
  score: number
  /** Combat rank from 1 to 9. Bosses are level 10. */
  level: number
  /** XP toward the next level. Level 9 stores 0. */
  xp: number
  armor: ArmorTier | null
  tunicColor: string
  hairColor: string
  inBoat: boolean
  swimming: boolean
  carryingFurniture: FurnitureEntity | null
  inventory: InventoryItem[]
  hotbarIndex: number
  spawnPlane: PlaneId
  spawnX: number
  spawnY: number
  hurtTimer: number
  swingTimer: number
  attackCooldown: number
  /** Seconds until Unstuck can be used again. */
  unstuckCooldown: number
  animTimer: number
  walkFrame: number
  buffs: ActiveBuffs
  alive: boolean
  respawnTimer: number
  lastInteractLabel?: string
}

export type BotRole =
  | 'builder'
  | 'miner'
  | 'raider'
  | 'trader'
  | 'scavenger'
  | 'farmer'

export interface BotKPIs {
  id: string
  handle: string
  role: BotRole
  blocksMined: number
  itemsCrafted: number
  floorsBuilt: number
  laddersBuilt: number
  bossesAssisted: number
  mobsSlain: number
  tradesCompleted: number
  deaths: number
  score: number
  deepestPlane: PlaneId
  highestPlane: PlaneId
}

export interface ChatMessage {
  id: string
  sender: string
  senderId: string
  text: string
  plane?: PlaneId
  at: number
  system?: boolean
  isBot?: boolean
}

export type GameMode = 'tutorial' | 'survival' | 'score_rush' | 'creative'

export interface QuestChapter {
  id: string
  index: number
  title: string
  summary: string
  objective: string
  rewardScore: number
  rewardItem?: { id: string; count: number }
  completed: boolean
  progress: number
  target: number
}

export interface TileDiff {
  plane: PlaneId
  tx: number
  ty: number
  tile: TileId
  by?: string
  rev?: number
}

export interface HumanTelemetryProfile {
  startedAt: number
  timeToWorkbenchSec: number | null
  deepestPlaneReached: PlaneId
  highestPlaneReached: PlaneId
  laddersBuilt: number
  tilesMined: number
  tilesPlaced: number
  distanceMoved: number
  openedCraft: boolean
  itemsCrafted: number
  swings: number
  hitsLanded: number
  bossesSlain: string[]
  causeOfDeath: string | null
  chaptersCompleted: number
}

export interface RemotePeerSnapshot {
  id: string
  handle: string
  displayName: string
  plane: PlaneId
  x: number
  y: number
  dir: Direction
  hp: number
  maxHp: number
  score: number
  level: number
  xp: number
  armor: ArmorTier | null
  tunicColor: string
  hairColor: string
  walkFrame: number
  swinging: boolean
  hurt: boolean
  alive: boolean
  /** Connection lost; they may be back within seconds. */
  away: boolean
  inBoat: boolean
  swimming: boolean
  carrying: FurnitureType | null
  heldItem: string | null
  lightRadius: number
}

export interface TraderOffer {
  id: string
  costItem: string
  costCount: number
  giveItem: string
  giveCount: number
  label: string
}
