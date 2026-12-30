// A private world (the tutorial or solo play) simulated in this browser.

import { GameEngine, type EngineOptions, type InputState } from '../game/engine'
import type { GameSession, SessionHandlers } from './game-session'

/** Longer frames are split in two so fast things cannot skip past thin walls. */
const LONG_FRAME_SEC = 0.024

export class LocalSession implements GameSession {
  readonly shared = false
  readonly engine: GameEngine

  constructor(options: Omit<EngineOptions, 'hooks' | 'headless'>, handlers: SessionHandlers) {
    this.engine = new GameEngine({
      ...options,
      hooks: { onActorEvent: (_actor, event) => handlers.onEvent(event) },
    })
  }

  frame(_now: number, dt: number, input: InputState): void {
    if (dt <= LONG_FRAME_SEC) {
      this.engine.step(dt, input)
      return
    }
    this.engine.step(dt / 2, input)
    this.engine.step(dt / 2, { ...input, interact: false })
  }

  click(tx: number, ty: number, button: 'left' | 'right'): void {
    this.engine.handleWorldClick(tx, ty, button)
  }

  selectHotbar(index: number): void {
    this.engine.selectHotbar(this.engine.player, index)
  }

  equipSlot(index: number): void {
    this.engine.equipSlot(this.engine.player, index)
  }

  useSlot(index: number): void {
    this.engine.useSlot(this.engine.player, index)
  }

  craft(recipeId: string): void {
    this.engine.craftForPlayer(recipeId)
  }

  trade(offerId: string): void {
    this.engine.executeTraderOffer(offerId)
  }

  moveChestItem(chestId: string, itemId: string, direction: 'take' | 'put'): void {
    this.engine.moveChestItem(this.engine.player, chestId, itemId, direction)
  }

  noteCraftOpened(): void {
    this.engine.telemetry.openedCraft = true
  }

  unstuck(): void {
    this.engine.unstuck(this.engine.player)
  }

  sendChat(text: string): void {
    this.engine.say(this.engine.player, text)
  }

  setIdentity(id: string, handle: string, displayName: string): void {
    this.engine.setIdentity(id, handle, displayName)
  }

  stop(): void {}
}
