// What the interface needs from a running world, whether it runs in this browser or in a room.

import type { GameEngine, InputState } from '../game/engine'
import type { ActorEvent } from '../game/engine-events'

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'disconnected'

export interface GameSession {
  /** The world to draw. In a room this mirrors the server's and must not be changed by the UI. */
  readonly engine: GameEngine
  /** True when the server runs this world. */
  readonly shared: boolean

  /** Runs once per rendered frame. `input.action` and `input.interact` may be single taps. */
  frame(now: number, dt: number, input: InputState): void

  click(tx: number, ty: number, button: 'left' | 'right'): void
  selectHotbar(index: number): void
  /** Holds the item in a bag slot. */
  equipSlot(index: number): void
  /** Eats, drinks, wears or holds the item in a bag slot. */
  useSlot(index: number): void
  craft(recipeId: string): void
  trade(offerId: string): void
  moveChestItem(chestId: string, itemId: string, direction: 'take' | 'put'): void
  noteCraftOpened(): void
  /** Teleports the player two tiles to the right. */
  unstuck(): void
  sendChat(text: string): void
  setIdentity(id: string, handle: string, displayName: string): void
  stop(): void
}

export interface SessionHandlers {
  onEvent: (event: ActorEvent) => void
}
