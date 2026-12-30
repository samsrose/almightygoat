// Names, limits and message shapes shared by the world room and the browser.

import { z } from 'zod'
import type { ActorEvent, WorldEffect } from '../game/engine-events'
import type { ActiveBuffs, ChatMessage, GameMode, InventoryItem, TileDiff } from '../game/types'

export const WORLD_ROOM = 'world'

export const WORLD_ID_RE = /^(room-[A-Z0-9]{4,8}|world-[a-z0-9-]{2,24})$/

export const SHARED_MODES = ['survival', 'score_rush', 'creative'] as const
export type SharedMode = Extract<GameMode, (typeof SHARED_MODES)[number]>

/** Simulation steps per second. Browsers send one input per step. */
export const STEP_RATE = 30
/** State updates per second. */
export const PATCH_RATE = 20

/** Close code for a connection replaced by the same account joining from elsewhere. */
export const CLOSE_REPLACED = 4011

export const joinOptions = z.object({
  worldId: z.string().regex(WORLD_ID_RE),
  mode: z.enum(SHARED_MODES),
})
export type JoinOptions = z.infer<typeof joinOptions>

const itemId = z.string().min(1).max(40)
const slotIndex = z.int().min(0).max(255)
const tileIndex = z.int().min(0).max(127)

/** Everything a browser may ask for besides moving. The server checks each one against the rules. */
export const clientMessages = {
  /** Handlers are registered: send the world. Also sent after every reconnection. */
  ready: z.object({}),
  click: z.object({ tx: tileIndex, ty: tileIndex, button: z.enum(['left', 'right']) }),
  hotbar: z.object({ index: z.int().min(0).max(8), seq: z.int().min(0) }),
  equip: z.object({ index: slotIndex }),
  use: z.object({ index: slotIndex }),
  craft: z.object({ recipeId: itemId }),
  trade: z.object({ offerId: itemId }),
  chest: z.object({ chestId: itemId, itemId, direction: z.enum(['take', 'put']) }),
  openedCraft: z.object({}),
  unstuck: z.object({}),
  chat: z.object({ text: z.string().max(400) }),
} as const

export type ClientMessages = { [K in keyof typeof clientMessages]: z.infer<(typeof clientMessages)[K]> }

/** What only its owner may see. */
export interface PrivateState {
  inventory: InventoryItem[]
  hotbarIndex: number
  /** The last hotbar choice the server has seen, so a slow reply cannot undo a newer one. */
  hotbarSeq: number
  buffs: ActiveBuffs
  quests: Array<[id: string, progress: number, completed: boolean]>
  day: number
  scoreRushRemainingSec: number
  unstuckCooldown: number
  telemetry: {
    deepestPlaneReached: number
    highestPlaneReached: number
    laddersBuilt: number
    tilesMined: number
    tilesPlaced: number
    itemsCrafted: number
    openedCraft: boolean
    bossesSlain: string[]
  }
}

export interface WorldSnapshot {
  /** Every edited tile, packed as in saves. */
  tiles: string
  chat: ChatMessage[]
}

export interface ServerMessages {
  snapshot: WorldSnapshot
  tiles: TileDiff[]
  effects: WorldEffect[]
  events: ActorEvent[]
  self: PrivateState
  chest: { chestId: string; items: InventoryItem[] }
  chat: ChatMessage
}
