// A shared world run by the server. This side sends inputs, predicts its own walking so the
// controls feel instant, and mirrors everything else.

import { Client, type InputHandle, Predict, type Room } from '@colyseus/sdk'
import { GameEngine, type InputState } from '../game/engine'
import { moveBody, readDirection, settleBody } from '../game/movement'
import type { InventoryItem } from '../game/types'
import { COLYSEUS_PATH } from '../net/colyseus-path'
import {
  CLOSE_REPLACED,
  WORLD_ROOM,
  type ClientMessages,
  type JoinOptions,
  type ServerMessages,
} from '../net/room-protocol'
import type { PlayerInput, PlayerView, WorldState } from '../net/world-state'
import type { ConnectionStatus, GameSession, SessionHandlers } from './game-session'
import {
  applyPrivateState,
  applySnapshot,
  mirrorEntities,
  mirrorFurniture,
  mirrorPeers,
  mirrorSelf,
  type ReadSmooth,
} from './world-mirror'

type WorldRoom = Room<unknown, WorldState>
type WorldPredict = Predict<WorldState>
type SelfPrediction = ReturnType<typeof createSelfPrediction>

/** Other players and creatures are drawn this far in the past, to glide between updates. */
const SMOOTHING_DELAY_MS = 100
/** A correction bigger than this is a teleport: jump there instead of gliding. */
const TELEPORT_PX = 32
const JOIN_TIMEOUT_MS = 12_000
const REJOIN_DELAYS_MS = [500, 1000, 2000, 4000, 8000]
/** How long our own facing direction wins over the server's after we stop walking. */
const FACING_HOLD_MS = 300
/** The world clock runs on its own here and is only corrected when it is off by this much. */
const CLOCK_SLACK_SEC = 0.35

const SMOOTHED_COLLECTIONS = ['players', 'mobs', 'bosses', 'projectiles', 'drops'] as const

export interface RoomSessionOptions extends JoinOptions {
  /** The current session token; read again for every attempt because it is renewed. */
  getToken: () => string | undefined
  /** Where the server is; defaults to the site this page came from. */
  origin?: string
}

export interface RoomSessionHandlers extends SessionHandlers {
  onStatus: (status: ConnectionStatus) => void
  /** The server will not have us back, for example because this account joined elsewhere. */
  onRefused: (message: string) => void
}

function errorCode(error: unknown): number {
  return typeof error === 'object' && error !== null && 'code' in error ? Number(error.code) : 0
}

const WORLD_BUSY = 409

/** Refusals that trying again would not change. */
function isFinalRefusal(error: unknown): boolean {
  return [400, 401, 403].includes(errorCode(error))
}

function describeError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Could not reach the world.'
}

/** Walks our own player ahead of the server with the same movement code it runs. */
function createSelfPrediction(
  predict: WorldPredict,
  view: PlayerView,
  input: InputHandle<PlayerInput>,
  engine: GameEngine,
) {
  return predict.reconciler(view, {
    input,
    smoothMs: 65,
    snap: TELEPORT_PX,
    step: ({ dt }, body, command) => {
      if (!body.alive) return
      settleBody(engine.world, body, dt)
      const heading = readDirection({
        up: command.moveY < 0,
        down: command.moveY > 0,
        left: command.moveX < 0,
        right: command.moveX > 0,
      })
      if (!heading) return
      moveBody(engine.world, body, heading.dx, heading.dy, dt, command.sprint, {
        isBot: false,
        creative: engine.mode === 'creative',
        fast: body.fast,
        lavaproof: body.lavaproof,
      })
    },
  })
}

export class RoomSession implements GameSession {
  readonly shared = true
  readonly engine: GameEngine
  private readonly client: Client
  private room: WorldRoom | null = null
  private predict: WorldPredict | null = null
  private input: InputHandle<PlayerInput> | null = null
  private self: SelfPrediction | null = null
  private selfView: PlayerView | null = null
  private readonly chests = new Map<string, InventoryItem[]>()
  private furnitureRevision = -1
  private hotbarSeq = 0
  private lastServerClock = -1
  private facingHeldUntil = 0
  /** Taps that happened between simulation steps, kept for the next one. */
  private tapped = { action: false, interact: false }
  private online = false
  private stopped = false

  constructor(
    private readonly options: RoomSessionOptions,
    private readonly handlers: RoomSessionHandlers,
  ) {
    this.engine = new GameEngine({ worldId: options.worldId, mode: options.mode })
    this.client = new Client(`${options.origin ?? window.location.origin}${COLYSEUS_PATH}`, {
      // The full path keeps Discord's proxy happy; the SDK would otherwise rewrite it.
      // The token already went in the matchmaking header, so it stays out of the socket address.
      urlBuilder: (url) => {
        url.searchParams.delete('_authToken')
        return url.toString()
      },
    })
  }

  /** Joins the world. Resolves once it can be drawn; rejects when it cannot be joined. */
  async join(): Promise<void> {
    this.handlers.onStatus('connecting')
    this.client.auth.token = this.options.getToken() ?? ''
    const { worldId, mode } = this.options
    const room = await this.openRoom({ worldId, mode })
    if (this.stopped) {
      void room.leave()
      return
    }
    try {
      await this.attach(room)
    } catch (error) {
      // Let go first, so this failure does not also start a rejoin of its own.
      this.detach()
      void room.leave()
      throw error
    }
  }

  /** Two people opening a world in the same instant can collide; the slower one just asks again. */
  private async openRoom(options: JoinOptions, retries = 3): Promise<WorldRoom> {
    try {
      return await this.client.joinOrCreate<WorldState>(WORLD_ROOM, options)
    } catch (error) {
      if (errorCode(error) !== WORLD_BUSY || retries === 0) throw error
      await new Promise((resolve) => setTimeout(resolve, 400))
      return this.openRoom(options, retries - 1)
    }
  }

  private attach(room: WorldRoom): Promise<void> {
    this.detach()
    this.room = room
    this.furnitureRevision = -1
    room.reconnection.maxDelay = 2000
    room.reconnection.maxRetries = 10

    const predict: WorldPredict = Predict.get(room, { mode: 'lerp', delay: SMOOTHING_DELAY_MS })
    for (const collection of SMOOTHED_COLLECTIONS) {
      predict.attachAll(collection, { mode: 'lerp', fields: ['x', 'y'], snap: TELEPORT_PX * 2 })
    }
    this.predict = predict
    this.input = room.input<PlayerInput>()

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('The world took too long to load.')), JOIN_TIMEOUT_MS)
      this.listen(room, 'snapshot', (snapshot) => applySnapshot(this.engine, snapshot))
      this.listen(room, 'tiles', (tiles) => this.engine.world.applyDiffs(tiles))
      this.listen(room, 'effects', (effects) => {
        for (const effect of effects) this.engine.showWorldEffect(effect)
      })
      this.listen(room, 'events', (events) => {
        for (const event of events) {
          this.engine.showActorEvent(event)
          this.handlers.onEvent(event)
        }
      })
      this.listen(room, 'chat', (message) => this.engine.pushChat(message, false))
      this.listen(room, 'chest', ({ chestId, items }) => {
        this.chests.set(chestId, items)
        const chest = this.engine.findChest(chestId)
        if (chest) chest.chestItems = items
      })
      this.listen(room, 'self', (self) => {
        applyPrivateState(this.engine, self, this.hotbarSeq)
        if (this.online) return
        clearTimeout(timeout)
        this.mirrorNow(room)
        this.setOnline(true)
        resolve()
      })

      room.onDrop(() => this.setOnline(false))
      room.onReconnect(() => this.send('ready', {}))
      room.onLeave((code) => {
        clearTimeout(timeout)
        reject(new Error('The world closed.'))
        const wasPlaying = this.room === room
        if (!wasPlaying || this.stopped) return
        this.setOnline(false)
        if (code === CLOSE_REPLACED) {
          this.handlers.onRefused('You joined this world from somewhere else.')
        } else {
          void this.rejoin()
        }
      })
      this.send('ready', {})
    })
  }

  /** Fills in the world before the first frame, so the interface opens on the right values. */
  private mirrorNow(room: WorldRoom): void {
    const { engine } = this
    const { state } = room
    const read: ReadSmooth = (view, field) => view[field]
    const self = state.players.get(room.sessionId)
    if (self) {
      mirrorSelf(engine, self)
      engine.player.x = self.x
      engine.player.y = self.y
    }
    this.syncClock(state)
    mirrorPeers(engine, state, room.sessionId, read)
    mirrorEntities(engine, state, read, 0)
    this.furnitureRevision = state.furnitureRevision
    mirrorFurniture(engine, state, this.chests)
  }

  private listen<K extends keyof ServerMessages>(
    room: WorldRoom,
    type: K,
    handle: (message: ServerMessages[K]) => void,
  ): void {
    room.onMessage(type, handle)
  }

  /** Starts over with a new connection, as after a server update. */
  private async rejoin(): Promise<void> {
    for (let attempt = 0; !this.stopped; attempt++) {
      const delay = REJOIN_DELAYS_MS[Math.min(attempt, REJOIN_DELAYS_MS.length - 1)]
      await new Promise((resolve) => setTimeout(resolve, delay))
      if (this.stopped) return
      try {
        await this.join()
        return
      } catch (error) {
        if (this.stopped) return
        this.handlers.onStatus('disconnected')
        if (isFinalRefusal(error)) {
          this.handlers.onRefused(describeError(error))
          return
        }
      }
    }
  }

  private setOnline(online: boolean): void {
    this.online = online
    this.handlers.onStatus(online ? 'connected' : 'disconnected')
  }

  private detach(): void {
    this.online = false
    this.self?.dispose()
    this.predict?.dispose()
    this.room = null
    this.predict = null
    this.input = null
    this.self = null
    this.selfView = null
  }

  private send<K extends keyof ClientMessages>(type: K, message: ClientMessages[K]): void {
    this.room?.send(type, message)
  }

  /** Sends something the player just did, unless the connection is down: stale taps help nobody. */
  private request<K extends keyof ClientMessages>(type: K, message: ClientMessages[K]): void {
    if (this.online) this.send(type, message)
  }

  frame(now: number, dt: number, input: InputState): void {
    const { engine, room, predict } = this
    this.tapped.action ||= input.action
    this.tapped.interact ||= input.interact
    engine.stepVisuals(dt)
    engine.timeSec += dt
    engine.dayTime01 = (engine.dayTime01 + dt / 180) % 1
    if (!room || !predict || !this.online) return

    const steps = predict.tick(now)
    this.trackSelf(room, predict)
    for (let i = 0; i < steps; i++) this.sendInput(input)

    const read: ReadSmooth = (view, field) => predict.value(view, field)
    this.syncClock(room.state)
    this.drawSelf(now, dt, input, read)
    mirrorPeers(engine, room.state, room.sessionId, read)
    mirrorEntities(engine, room.state, read, dt)
    if (room.state.furnitureRevision !== this.furnitureRevision) {
      this.furnitureRevision = room.state.furnitureRevision
      mirrorFurniture(engine, room.state, this.chests)
    }
  }

  /** Points prediction at our entry in the state, which is a new object after a rejoin. */
  private trackSelf(room: WorldRoom, predict: WorldPredict): void {
    const view = room.state.players.get(room.sessionId) ?? null
    if (view === this.selfView) return
    this.self?.dispose()
    this.selfView = view
    this.self = view && this.input ? createSelfPrediction(predict, view, this.input, this.engine) : null
  }

  private sendInput(held: InputState): void {
    if (!this.input) return
    const command = this.input.data
    command.moveX = Number(held.right) - Number(held.left)
    command.moveY = Number(held.down) - Number(held.up)
    command.sprint = held.sprint
    command.action = held.action || this.tapped.action
    command.interact = this.tapped.interact
    command.aimX = held.targetTile?.tx ?? -1
    command.aimY = held.targetTile?.ty ?? -1
    this.input.send()
    this.tapped = { action: false, interact: false }
  }

  private syncClock({ timeSec, dayTime01 }: WorldState): void {
    if (timeSec === this.lastServerClock) return
    this.lastServerClock = timeSec
    if (Math.abs(this.engine.timeSec - timeSec) > CLOCK_SLACK_SEC) this.engine.timeSec = timeSec
    this.engine.dayTime01 = dayTime01
  }

  private drawSelf(now: number, dt: number, input: InputState, read: ReadSmooth): void {
    const { selfView: view, self } = this
    if (!view || !self) return
    const { player } = this.engine
    mirrorSelf(this.engine, view)
    player.x = read(view, 'x')
    player.y = read(view, 'y')
    player.stamina = self.state.stamina
    player.inBoat = self.state.inBoat
    player.swimming = self.state.swimming

    const heading = view.alive ? readDirection(input) : null
    if (heading) {
      player.dir = heading.dir
      this.facingHeldUntil = now + FACING_HOLD_MS
      player.animTimer += dt * (input.sprint ? 12 : player.swimming ? 7 : 9)
      player.walkFrame = Math.floor(player.animTimer) % 4
    } else {
      player.walkFrame = 0
      if (now > this.facingHeldUntil) player.dir = view.dir
    }
  }

  click(tx: number, ty: number, button: 'left' | 'right'): void {
    if (!this.engine.world.inBounds(tx, ty)) return
    this.facingHeldUntil = 0
    this.request('click', { tx, ty, button })
  }

  selectHotbar(index: number): void {
    if (!this.online) return
    // Shown at once; the server's copy follows.
    this.engine.selectHotbar(this.engine.player, index)
    this.send('hotbar', { index, seq: ++this.hotbarSeq })
  }

  equipSlot(index: number): void {
    if (index < 9) this.selectHotbar(index)
    else this.request('equip', { index })
  }

  useSlot(index: number): void {
    this.request('use', { index })
  }

  craft(recipeId: string): void {
    this.request('craft', { recipeId })
  }

  trade(offerId: string): void {
    this.request('trade', { offerId })
  }

  moveChestItem(chestId: string, itemId: string, direction: 'take' | 'put'): void {
    this.request('chest', { chestId, itemId, direction })
  }

  noteCraftOpened(): void {
    this.request('openedCraft', {})
  }

  unstuck(): void {
    this.request('unstuck', {})
  }

  sendChat(text: string): void {
    const line = text.trim().slice(0, 140)
    if (line) this.request('chat', { text: line })
  }

  /** The server knows who we are from the session token. */
  setIdentity(): void {}

  stop(): void {
    this.stopped = true
    const { room } = this
    this.detach()
    if (room) void room.leave()
    this.handlers.onStatus('offline')
  }
}
