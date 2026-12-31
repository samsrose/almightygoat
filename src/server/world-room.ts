// One shared world. The room runs the only real simulation: browsers send inputs and requests,
// and everything they see comes from here.

import { type AuthContext, type Client, Room, ServerError, validate } from '@colyseus/core'
import type { ActorEvent, WorldEffect } from '../game/engine-events'
import { GameEngine, type InputState } from '../game/engine'
import type { PlayerSeat } from '../game/player-seat'
import { restoreSeat } from '../game/save'
import { packEdits } from '../game/tile-codec'
import type { ChatMessage, TileDiff } from '../game/types'
import {
  CLOSE_REPLACED,
  clientMessages,
  joinOptions,
  PATCH_RATE,
  STEP_RATE,
  type ServerMessages,
  type SharedMode,
} from '../net/room-protocol'
import { PlayerInput, PlayerView, WorldState } from '../net/world-state'
import type { SessionPlayer } from './api/index'
import type { RealmPresence } from './realm-presence'
import { WorldStore, worldKey } from './world-store'
import { describePrivateState, syncFurniture, syncPlayer, syncWorld } from './world-sync'

export interface WorldRoomServices {
  store: WorldStore
  authenticate: (token: string, context: AuthContext) => Promise<SessionPlayer | null>
  realms: RealmPresence
}

const MAX_PLAYERS = 32
const MAX_OPEN_ROOMS = 200
const RECONNECT_SEC = 30
const BOSS_RESPAWN_SEC = 600
/** Late inputs a player may catch up on at once. Beyond this, extra ones wait or are dropped. */
const MAX_INPUT_CREDIT = 6
const SAVE_TILES_EVERY_SEC = 5
const SAVE_PLAYERS_EVERY_SEC = 20
const CHAT_LINES = 5
const CHAT_WINDOW_MS = 5000

type GameClient = Client<{ auth: SessionPlayer; messages: ServerMessages }>

/** The connection-side half of a player; their game-side half is the seat. */
interface Visitor {
  client: GameClient
  player: SessionPlayer
  seat: PlayerSeat
  /** The browser has its handlers up and has been sent the world. */
  ready: boolean
  inputCredit: number
  hotbarSeq: number
  events: ActorEvent[]
  lastSelf: string
  openChestId: string | null
  lastChest: string
  chatTimes: number[]
}

/** Worlds that are open or still saving, so no world ever runs twice at once. */
const openWorlds = new Map<string, { closing: Promise<void> | null }>()

export function createWorldRoom({ store, authenticate, realms }: WorldRoomServices) {
  return class WorldRoom extends Room<{ state: WorldState; client: GameClient; input: PlayerInput }> {
    state = new WorldState()
    maxClients = MAX_PLAYERS
    patchRate = 1000 / PATCH_RATE
    maxMessagesPerSecond = 120
    inputs = this.defineInput(PlayerInput, {
      bufferMaxSize: 64,
      sanitize: { moveX: [-1, 1], moveY: [-1, 1], aimX: [-1, 127], aimY: [-1, 127] },
    })

    private engine!: GameEngine
    private openKey = ''
    private worldId = ''
    private mode: SharedMode = 'survival'
    private storageKey: string | null = null
    private readonly visitors = new Map<string, Visitor>()
    private readonly visitorBySeat = new Map<PlayerSeat, Visitor>()
    private tileChanges: TileDiff[] = []
    private unsavedTiles: TileDiff[] = []
    private effects: WorldEffect[] = []
    private furnitureSignature = ''
    private saving: Promise<void> = Promise.resolve()

    static async onAuth(token: string, _options: unknown, context: AuthContext) {
      const player = await authenticate(token, context)
      if (!player) throw new ServerError(401, 'Sign in again.')
      return player
    }

    messages = {
      ready: validate(clientMessages.ready, (client: GameClient) => this.welcome(client)),
      click: validate(clientMessages.click, (client: GameClient, { tx, ty, button }) => {
        this.withSeat(client, ({ actor }) => this.engine.clickWorld(actor, tx, ty, button))
      }),
      hotbar: validate(clientMessages.hotbar, (client: GameClient, { index, seq }) => {
        const visitor = this.visitors.get(client.sessionId)
        if (!visitor) return
        this.engine.selectHotbar(visitor.seat.actor, index)
        visitor.hotbarSeq = seq
      }),
      equip: validate(clientMessages.equip, (client: GameClient, { index }) => {
        this.withSeat(client, ({ actor }) => this.engine.equipSlot(actor, index))
      }),
      use: validate(clientMessages.use, (client: GameClient, { index }) => {
        this.withSeat(client, ({ actor }) => this.engine.useSlot(actor, index))
      }),
      craft: validate(clientMessages.craft, (client: GameClient, { recipeId }) => {
        this.withSeat(client, (seat) => this.engine.craft(seat, recipeId))
      }),
      trade: validate(clientMessages.trade, (client: GameClient, { offerId }) => {
        this.withSeat(client, ({ actor }) => {
          if (this.engine.isTraderNear(actor)) this.engine.trade(actor, offerId)
        })
      }),
      chest: validate(clientMessages.chest, (client: GameClient, { chestId, itemId, direction }) => {
        this.withSeat(client, ({ actor }) =>
          this.engine.moveChestItem(actor, chestId, itemId, direction),
        )
      }),
      openedCraft: validate(clientMessages.openedCraft, (client: GameClient) => {
        this.withSeat(client, ({ telemetry }) => {
          telemetry.openedCraft = true
        })
      }),
      unstuck: validate(clientMessages.unstuck, (client: GameClient) => {
        this.withSeat(client, ({ actor }) => this.engine.unstuck(actor))
      }),
      chat: validate(clientMessages.chat, (client: GameClient, { text }) => this.chat(client, text)),
    }

    async onCreate(rawOptions: unknown) {
      const options = joinOptions.safeParse(rawOptions)
      if (!options.success) throw new ServerError(400, 'Unknown world.')
      const { worldId, mode } = options.data
      this.worldId = worldId
      this.mode = mode
      await this.claimWorld(`${mode}:${worldId}`)

      try {
        this.engine = new GameEngine({
          worldId,
          mode,
          headless: true,
          bossRespawnSec: BOSS_RESPAWN_SEC,
          hooks: {
            onActorEvent: (actor, event) => this.queueEvent(actor.id, event),
            onWorldEffect: (effect) => this.effects.push(effect),
            onTileDiff: (diff) => this.tileChanges.push(diff),
            onChat: (message) => this.broadcast('chat', this.publicChat(message)),
          },
        })
        this.storageKey = worldKey(worldId, mode)
        if (this.storageKey) await store.loadWorld(this.storageKey, this.engine)
      } catch (error) {
        openWorlds.delete(this.openKey)
        throw error
      }

      this.trackFurniture()
      this.publishPlayers()
      syncWorld(this.state, this.engine)
      this.setFixedTimestep(({ dt }) => this.step(dt), STEP_RATE)
      this.clock.setInterval(() => void this.save({ players: false }), SAVE_TILES_EVERY_SEC * 1000)
      this.clock.setInterval(() => void this.save({ players: true }), SAVE_PLAYERS_EVERY_SEC * 1000)
    }

    private async claimWorld(key: string): Promise<void> {
      // Someone coming back just as the last player left waits for that save to finish.
      await openWorlds.get(key)?.closing
      if (openWorlds.has(key)) throw new ServerError(409, 'This world is full.')
      if (openWorlds.size >= MAX_OPEN_ROOMS) throw new ServerError(503, 'The server is full.')
      openWorlds.set(key, { closing: null })
      this.openKey = key
    }

    async onJoin(client: GameClient) {
      const player = client.auth!
      // Read first: nothing below waits, so two quick joins cannot both create a body.
      await this.saving
      const save = await store.readPlayer(this.engine, player)
      const previous = [...this.visitors.values()].find((v) => v.player.playerId === player.playerId)
      let seat: PlayerSeat
      if (previous) {
        // The same account from another tab or device: the newest one takes over the body.
        seat = previous.seat
        this.forget(previous)
        previous.client.leave(CLOSE_REPLACED, 'Joined from somewhere else.')
      } else {
        seat = this.engine.addPlayer({
          id: player.playerId,
          handle: player.handle,
          displayName: player.displayName,
        })
        try {
          restoreSeat(this.engine, seat, save)
        } catch (error) {
          // An unreadable save from before the server kept them must not lock the player out.
          console.warn(`[world ${this.openKey}] could not restore a player:`, error)
          this.engine.removePlayer(seat)
          seat = this.engine.addPlayer({
            id: player.playerId,
            handle: player.handle,
            displayName: player.displayName,
          })
        }
      }
      seat.away = false

      const visitor: Visitor = {
        client,
        player,
        seat,
        ready: false,
        inputCredit: 0,
        hotbarSeq: 0,
        events: [],
        lastSelf: '',
        openChestId: null,
        lastChest: '',
        chatTimes: [],
      }
      this.visitors.set(client.sessionId, visitor)
      this.visitorBySeat.set(seat, visitor)
      this.publishPlayers()
      const view = new PlayerView()
      syncPlayer(view, this.engine, seat)
      this.state.players.set(client.sessionId, view)
    }

    onDrop(client: GameClient) {
      const visitor = this.visitors.get(client.sessionId)
      if (!visitor) return
      visitor.seat.away = true
      visitor.ready = false
      // Refused or run out of time: Colyseus calls `onLeave` itself, which saves the player.
      this.allowReconnection(client, RECONNECT_SEC).catch(() => {})
    }

    onReconnect(client: GameClient) {
      const visitor = this.visitors.get(client.sessionId)
      if (!visitor) return
      visitor.client = client
      visitor.seat.away = false
    }

    async onLeave(client: GameClient) {
      const visitor = this.visitors.get(client.sessionId)
      // Already gone when the same account took over from another connection.
      if (!visitor) return
      this.forget(visitor)
      this.publishPlayers()
      this.engine.removePlayer(visitor.seat)
      await this.enqueueSave(() => store.savePlayer(this.engine, visitor.seat, visitor.player))
    }

    async onDispose() {
      const world = openWorlds.get(this.openKey)
      if (!world) return
      const done = this.save({ players: true, state: true })
      world.closing = done
      await done
      openWorlds.delete(this.openKey)
      realms.set(this.mode, this.worldId, 0)
    }

    onUncaughtException(error: Error, method: string) {
      // A refused visitor is not a fault.
      if (error.cause instanceof ServerError) return
      console.error(`[world ${this.openKey}] ${method} failed:`, error)
    }

    private forget(visitor: Visitor): void {
      this.visitors.delete(visitor.client.sessionId)
      this.visitorBySeat.delete(visitor.seat)
      this.state.players.delete(visitor.client.sessionId)
    }

    private publishPlayers(): void {
      realms.set(this.mode, this.worldId, this.visitors.size)
    }

    private withSeat(client: GameClient, act: (seat: PlayerSeat) => void): void {
      const visitor = this.visitors.get(client.sessionId)
      if (visitor) act(visitor.seat)
    }

    // ---- Simulation ----

    private step(dt: number): void {
      this.engine.advance(dt, (seat) => this.takeInputs(seat))
    }

    /**
     * The inputs to apply this step. One is earned per step and a few can be saved up, so a
     * burst after a network hiccup catches up while sending faster than real time gains nothing.
     */
    private *takeInputs(seat: PlayerSeat): Generator<InputState> {
      const visitor = this.visitorBySeat.get(seat)
      if (!visitor) return
      visitor.inputCredit = Math.min(MAX_INPUT_CREDIT, visitor.inputCredit + 1)
      const pending = this.inputs.get(visitor.client.sessionId)
      while (visitor.inputCredit >= 1) {
        const input = pending.next()
        if (!input) return
        visitor.inputCredit--
        yield {
          up: input.moveY < 0,
          down: input.moveY > 0,
          left: input.moveX < 0,
          right: input.moveX > 0,
          sprint: input.sprint,
          action: input.action,
          interact: input.interact,
          targetTile: input.aimX >= 0 && input.aimY >= 0 ? { tx: input.aimX, ty: input.aimY } : null,
        }
      }
    }

    private queueEvent(playerId: string, event: ActorEvent): void {
      const visitor = [...this.visitors.values()].find((v) => v.player.playerId === playerId)
      if (!visitor) return
      visitor.events.push(event)
      if (event.type === 'openChest') {
        visitor.openChestId = event.chestId
        visitor.lastChest = ''
      }
      if (event.type === 'questCompleted' || event.type === 'bossDefeated' || event.type === 'scoreRushFinished') {
        void this.enqueueSave(() => store.savePlayer(this.engine, visitor.seat, visitor.player))
      }
    }

    // ---- Sending ----

    /** Runs just before every state update, so messages and state describe the same moment. */
    onBeforePatch() {
      this.trackFurniture()
      syncWorld(this.state, this.engine)
      const tiles = this.tileChanges.map(({ plane, tx, ty, tile }) => ({ plane, tx, ty, tile }))
      this.unsavedTiles.push(...this.tileChanges)
      this.tileChanges = []
      const effects = this.effects
      this.effects = []

      for (const [sessionId, visitor] of this.visitors) {
        const view = this.state.players.get(sessionId)
        if (view) syncPlayer(view, this.engine, visitor.seat)
        if (!visitor.ready) {
          visitor.events = []
          continue
        }
        const { client, seat } = visitor
        if (tiles.length > 0) client.send('tiles', tiles)
        const visible = effects.filter((effect) => effect.plane === seat.actor.plane)
        if (visible.length > 0) client.send('effects', visible)
        this.sendPrivateState(visitor)
        this.sendOpenChest(visitor)
        // Last, so a panel that opens finds its contents already there.
        if (visitor.events.length > 0) {
          client.send('events', visitor.events)
          visitor.events = []
        }
      }
    }

    private trackFurniture(): void {
      const signature = this.engine.world.furniture
        .map((f) => `${f.id}:${f.plane}:${f.tx}:${f.ty}`)
        .join('|')
      if (signature === this.furnitureSignature) return
      this.furnitureSignature = signature
      syncFurniture(this.state, this.engine)
    }

    private sendPrivateState(visitor: Visitor): void {
      const self = describePrivateState(visitor.seat, visitor.hotbarSeq)
      const signature = JSON.stringify(self)
      if (signature === visitor.lastSelf) return
      visitor.lastSelf = signature
      visitor.client.send('self', self)
    }

    /** Keeps an open chest up to date while others use it too. */
    private sendOpenChest(visitor: Visitor): void {
      if (!visitor.openChestId) return
      const chest = this.engine.findChest(visitor.openChestId)
      if (!chest) {
        visitor.openChestId = null
        return
      }
      const items = chest.chestItems ?? []
      const signature = JSON.stringify(items)
      if (signature === visitor.lastChest) return
      visitor.lastChest = signature
      visitor.client.send('chest', { chestId: chest.id, items })
    }

    private welcome(client: GameClient): void {
      const visitor = this.visitors.get(client.sessionId)
      if (!visitor) return
      client.send('snapshot', {
        tiles: packEdits(this.engine.world),
        chat: this.engine.chat.map((message) => this.publicChat(message)),
      })
      visitor.ready = true
      visitor.lastSelf = ''
      visitor.lastChest = ''
    }

    private chat(client: GameClient, text: string): void {
      const visitor = this.visitors.get(client.sessionId)
      if (!visitor) return
      const now = Date.now()
      visitor.chatTimes = visitor.chatTimes.filter((at) => now - at < CHAT_WINDOW_MS)
      if (visitor.chatTimes.length >= CHAT_LINES) {
        visitor.events.push({ type: 'toast', text: 'Slow down a little before you chat again.' })
        return
      }
      visitor.chatTimes.push(now)
      this.engine.say(visitor.seat.actor, text)
    }

    /** Swaps the sender's account id for their session id. */
    private publicChat(message: ChatMessage): ChatMessage {
      if (message.system) return message
      const sender = [...this.visitors.values()].find((v) => v.player.playerId === message.senderId)
      return { ...message, senderId: sender?.client.sessionId ?? 'gone' }
    }

    // ---- Saving ----

    /** Saves run one after another, and a failed one is logged without stopping the game. */
    private enqueueSave(write: () => Promise<void>): Promise<void> {
      this.saving = this.saving.then(write).catch((error) => {
        console.error(`[world ${this.openKey}] save failed:`, error)
      })
      return this.saving
    }

    private save({ players, state = players }: { players: boolean; state?: boolean }): Promise<void> {
      return this.enqueueSave(async () => {
        const key = this.storageKey
        if (key) {
          const tiles = [...this.unsavedTiles, ...this.tileChanges]
          await store.saveTiles(key, tiles)
          this.unsavedTiles = this.unsavedTiles.filter((edit) => !tiles.includes(edit))
          if (state) await store.saveState(key, this.engine)
        }
        if (!players) return
        for (const { seat, player } of this.visitors.values()) {
          await store.savePlayer(this.engine, seat, player)
        }
      })
    }
  }
}
