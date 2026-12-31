// Shared worlds end to end: the real server and the real browser session over a real socket.

import { afterEach, describe, expect, test } from 'bun:test'
import './support/browser-origin'
import { Client } from '@colyseus/sdk'
import type { InputState } from '../src/game/engine'
import type { ActorEvent } from '../src/game/engine-events'
import { TileId } from '../src/game/types'
import { COLYSEUS_PATH } from '../src/net/colyseus-path'
import { WORLD_ROOM, type SharedMode } from '../src/net/room-protocol'
import type { WorldState } from '../src/net/world-state'
import { startGameServer, type GameServerOptions } from '../src/server/game-server'
import type { ConnectionStatus } from '../src/session/game-session'
import { RoomSession } from '../src/session/room-session'
import { createTestDatabase, serveTestSite } from './support/server'

const IDLE: InputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  action: false,
  interact: false,
}

const DISCORD_APP = '123456789012345678'

type GameServer = Awaited<ReturnType<typeof startGameServer>>

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(what: string, check: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await sleep(20)
  }
}

let nextPort = 21_000 + Math.floor(Math.random() * 20_000)

async function startServer(db = createTestDatabase(), port = nextPort++) {
  const origin = `http://127.0.0.1:${port}`
  const env: GameServerOptions['env'] = {
    APP_ORIGIN: origin,
    DISCORD_CLIENT_ID: DISCORD_APP,
    db,
    serveSite: serveTestSite,
  }
  const server: GameServer = await startGameServer({ env, port, hostname: '127.0.0.1' })
  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    await server.stop()
  }
  cleanups.push(stop)
  return { origin, db, port, stop }
}

async function signIn(origin: string, name: string): Promise<string> {
  const res = await fetch(`${origin}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle: name, displayName: name }),
  })
  expect(res.status).toBe(200)
  return ((await res.json()) as { token: string }).token
}

/** A player whose screen refreshes about 60 times a second. */
async function play(
  origin: string,
  token: string,
  { worldId = 'room-TEST1', mode = 'survival' as SharedMode } = {},
) {
  const events: ActorEvent[] = []
  const statuses: ConnectionStatus[] = []
  const refusals: string[] = []
  const session = new RoomSession(
    { worldId, mode, origin, getToken: () => token },
    {
      onEvent: (event) => events.push(event),
      onStatus: (status) => statuses.push(status),
      onRefused: (message) => refusals.push(message),
    },
  )
  const held: InputState = { ...IDLE }
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    session.frame(now, Math.min(0.033, (now - last) / 1000), held)
    last = now
  }, 16)
  const stop = () => {
    clearInterval(timer)
    session.stop()
  }
  cleanups.push(stop)
  await session.join()
  await until('the first state', () => session.engine.player.x > 0 && session.engine.player.inventory.length > 0)
  return { session, engine: session.engine, events, statuses, refusals, held, stop }
}

type Player = Awaited<ReturnType<typeof play>>

const countOf = (player: Player, itemId: string) =>
  player.engine.player.inventory.filter((it) => it.id === itemId).reduce((n, it) => n + it.count, 0)

/** Holds an item, wherever it sits in the bag. */
async function hold(player: Player, itemId: string): Promise<void> {
  const self = player.engine.player
  await until(`${itemId} in the bag`, () => countOf(player, itemId) > 0)
  player.session.equipSlot(self.inventory.findIndex((it) => it.id === itemId))
  await until(`${itemId} to be held`, () => self.inventory[self.hotbarIndex]?.id === itemId)
}

/** Tiles in reach where a block can go, nearest first. */
function findFreeTiles({ engine }: Player): Array<{ tx: number; ty: number }> {
  const { x, y, plane } = engine.player
  const free: Array<{ tx: number; ty: number; distance: number }> = []
  for (let ty = Math.floor(y / 16) - 2; ty <= Math.floor(y / 16) + 2; ty++) {
    for (let tx = Math.floor(x / 16) - 2; tx <= Math.floor(x / 16) + 2; tx++) {
      const distance = Math.hypot(tx * 16 + 8 - x, ty * 16 + 8 - y)
      if (distance < 18 || distance > 36) continue
      if (engine.world.furniture.some((f) => f.plane === plane && f.tx === tx && f.ty === ty)) continue
      if (engine.world.canPlaceTileAt(plane, tx, ty, TileId.WOOD_WALL)) free.push({ tx, ty, distance })
    }
  }
  if (free.length === 0) throw new Error('No free tile near the player')
  return free.sort((a, b) => a.distance - b.distance)
}

function starterChest(player: Player) {
  const chest = player.engine.world.furniture.find((f) => f.id === 'furn_starter_chest')
  if (!chest) throw new Error('Starter chest missing')
  return chest
}

async function walkNear(player: Player, tx: number, ty: number, maxDist = 36): Promise<void> {
  const targetX = tx * 16 + 8
  const targetY = ty * 16 + 8
  const deadline = Date.now() + 8000
  while (Math.hypot(player.engine.player.x - targetX, player.engine.player.y - targetY) > maxDist) {
    if (Date.now() > deadline) throw new Error(`Timed out walking to ${tx},${ty}`)
    const dx = targetX - player.engine.player.x
    const dy = targetY - player.engine.player.y
    player.held.left = dx < -4
    player.held.right = dx > 4
    player.held.up = dy < -4
    player.held.down = dy > 4
    await sleep(40)
  }
  player.held.left = false
  player.held.right = false
  player.held.up = false
  player.held.down = false
  await sleep(80)
}

async function openChest(player: Player, chest: { id: string; tx: number; ty: number }): Promise<void> {
  await walkNear(player, chest.tx, chest.ty)
  player.session.click(chest.tx, chest.ty, 'right')
  await until('the chest to open', () => player.events.some((e) => e.type === 'openChest' && e.chestId === chest.id))
}

async function takeFromChest(player: Player, itemId: string, needed: number): Promise<void> {
  const chest = starterChest(player)
  await openChest(player, chest)
  const deadline = Date.now() + 5000
  while (countOf(player, itemId) < needed) {
    if (Date.now() > deadline) throw new Error(`Timed out taking ${itemId} from the starter chest`)
    player.session.moveChestItem(chest.id, itemId, 'take')
    await sleep(80)
  }
}

async function craftWoodWalls(player: Player): Promise<void> {
  await takeFromChest(player, 'wood', 6)
  player.session.craft('wb_wood_wall')
  await until('wood walls in the bag', () => countOf(player, 'wood_wall_item') > 0)
}

describe('Shared worlds', () => {
  test('refuses visitors without a valid session and worlds with bad names', async () => {
    const { origin } = await startServer()
    const client = new Client(`${origin}${COLYSEUS_PATH}`, { urlBuilder: (url) => url.toString() })
    const join = (worldId: string) =>
      client.joinOrCreate<WorldState>(WORLD_ROOM, { worldId, mode: 'survival' }).then(
        () => 'joined',
        (error: { code: number }) => error.code,
      )
    client.auth.token = 'fbs_forged'
    expect(await join('room-TEST1')).toBe(401)
    client.auth.token = await signIn(origin, 'ada')
    expect(await join('../etc')).toBe(400)
  })

  test('refuses creative and score rush rooms', async () => {
    const { origin } = await startServer()
    const client = new Client(`${origin}${COLYSEUS_PATH}`, { urlBuilder: (url) => url.toString() })
    client.auth.token = await signIn(origin, 'ada')
    const join = (mode: string) =>
      client.joinOrCreate<WorldState>(WORLD_ROOM, { worldId: 'room-TEST1', mode }).then(
        () => 'joined',
        (error: { code: number }) => error.code,
      )
    expect(await join('creative')).toBe(400)
    expect(await join('score_rush')).toBe(400)
  })

  test('lets the Discord Activity in, and no other site', async () => {
    const { origin } = await startServer()
    const token = await signIn(origin, 'ada')
    const joinFrom = (site: string) =>
      fetch(`${origin}${COLYSEUS_PATH}/matchmake/joinOrCreate/${WORLD_ROOM}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, Origin: site },
        body: JSON.stringify({ worldId: 'room-TEST1', mode: 'survival' }),
      })
    expect((await joinFrom(`https://${DISCORD_APP}.discordsays.com`)).status).toBe(200)
    expect((await joinFrom('https://999999999999999999.discordsays.com')).status).toBe(403)
    expect((await joinFrom('https://evil.example')).status).toBe(403)
  })

  test('two players see each other move, and prediction agrees with the server', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const bob = await play(origin, await signIn(origin, 'bob'))
    await until('both to appear', () => ada.engine.remotePeers.size === 1 && bob.engine.remotePeers.size === 1)

    const adaSeenByBob = () => [...bob.engine.remotePeers.values()][0]!
    expect(adaSeenByBob().displayName).toBe('ada')
    const start = { x: ada.engine.player.x, y: ada.engine.player.y }
    const walk = async (key: 'left' | 'right' | 'up' | 'down') => {
      ada.held[key] = true
      await sleep(350)
      ada.held[key] = false
      await sleep(50)
    }
    for (const key of ['right', 'down', 'left', 'left', 'up'] as const) await walk(key)
    const { player } = ada.engine
    expect(Math.hypot(player.x - start.x, player.y - start.y)).toBeGreaterThan(4)
    await sleep(500)
    // Standing still, the predicted spot, the server's spot and what others see are the same.
    expect(adaSeenByBob().x).toBeCloseTo(player.x, 1)
    expect(adaSeenByBob().y).toBeCloseTo(player.y, 1)
  })

  test('blocks reach everyone and survive a server restart', async () => {
    const first = await startServer()
    const token = await signIn(first.origin, 'ada')
    const ada = await play(first.origin, token)
    const bob = await play(first.origin, await signIn(first.origin, 'bob'))

    await craftWoodWalls(ada)
    await hold(ada, 'wood_wall_item')
    const { tx, ty } = findFreeTiles(ada)[0]!
    const { plane } = ada.engine.player
    ada.session.click(tx, ty, 'right')
    await until('Bob to see the block', () => bob.engine.world.getTile(plane, tx, ty) === TileId.WOOD_WALL)
    expect(ada.engine.world.getTile(plane, tx, ty)).toBe(TileId.WOOD_WALL)

    // Someone joining later gets it too.
    const eve = await play(first.origin, await signIn(first.origin, 'eve'))
    expect(eve.engine.world.getTile(plane, tx, ty)).toBe(TileId.WOOD_WALL)
    // A different private room is a separate world.
    const other = await play(first.origin, token, { worldId: 'room-TEST2' })
    expect(other.engine.world.getTile(plane, tx, ty)).not.toBe(TileId.WOOD_WALL)

    for (const player of [ada, bob, eve, other]) player.stop()
    await first.stop()
    const second = await startServer(first.db, first.port)
    const again = await play(second.origin, token)
    expect(again.engine.world.getTile(plane, tx, ty)).toBe(TileId.WOOD_WALL)
  }, 25_000)

  test('unstuck moves the player two tiles to the right', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const startX = ada.engine.player.x
    const startY = ada.engine.player.y
    ada.session.unstuck()
    await until('the unstuck teleport', () => Math.abs(ada.engine.player.x - (startX + 32)) < 0.5)
    expect(ada.engine.player.x).toBeCloseTo(startX + 32, 0)
    expect(ada.engine.player.y).toBeCloseTo(startY, 0)
    await until('the unstuck cooldown', () => ada.engine.player.unstuckCooldown > 0)
    ada.session.unstuck()
    await sleep(250)
    expect(ada.engine.player.x).toBeCloseTo(startX + 32, 0)
  })

  test('the server decides what crafting costs and what a bag holds', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const before = JSON.stringify(ada.engine.player.inventory)
    // Changing the browser's copy gains nothing.
    ada.engine.player.inventory.push({ id: 'gem_sword', count: 1 })
    ada.session.craft('no_such_recipe')
    ada.session.craft('gem_sword')
    ada.session.trade('no_such_offer')
    ada.session.useSlot(200)
    ada.session.selectHotbar(3)
    await sleep(300)
    expect(countOf(ada, 'gem_sword')).toBe(0)
    expect(JSON.stringify(ada.engine.player.inventory)).toBe(before)
    expect(ada.engine.player.hotbarIndex).toBe(3)
    expect(ada.statuses.at(-1)).toBe('connected')
  })

  test('a chest is shared: what one player puts in, another takes out', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const bob = await play(origin, await signIn(origin, 'bob'))
    const chest = starterChest(ada)
    const chestSeenBy = (player: Player) =>
      player.engine.world.furniture.find((f) => f.id === chest.id)
    await openChest(ada, chest)
    await openChest(bob, chest)
    const inChest = (player: Player) =>
      (chestSeenBy(player)?.chestItems ?? []).find((it) => it.id === 'apple')?.count ?? 0
    const [chestBefore, adaBefore, bobBefore] = [inChest(ada), countOf(ada, 'apple'), countOf(bob, 'apple')]
    ada.session.moveChestItem(chest.id, 'apple', 'put')
    await until('Bob to see the apples', () => inChest(bob) > chestBefore)
    const moved = inChest(bob) - chestBefore
    expect(countOf(ada, 'apple')).toBe(adaBefore - moved)
    bob.session.moveChestItem(chest.id, 'apple', 'take')
    await until('Bob to have it', () => countOf(bob, 'apple') > bobBefore)
    await until('Ada to see it leave', () => inChest(ada) === inChest(bob))
  })

  test('everyone sees the same creatures, bosses and time of day', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const bob = await play(origin, await signIn(origin, 'bob'))
    await until('creatures to appear', () => ada.engine.mobs.length > 0 && bob.engine.mobs.length > 0, 10_000)
    await sleep(200)
    const ids = (player: Player) => player.engine.mobs.map((m) => m.id).sort()
    expect(ids(bob)).toEqual(ids(ada))
    expect(bob.engine.bosses.map((b) => b.kind)).toEqual(ada.engine.bosses.map((b) => b.kind))
    expect(ada.engine.bosses.length).toBeGreaterThan(0)
    expect(Math.abs(bob.engine.dayTime01 - ada.engine.dayTime01)).toBeLessThan(0.01)
  }, 15_000)

  test('a dropped connection resumes in place, and others see the player as away meanwhile', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const bob = await play(origin, await signIn(origin, 'bob'))
    // The SDK only resumes connections that have been up for a while.
    await sleep(5200)
    const adaId = [...bob.engine.remotePeers.keys()][0]!
    const { room } = ada.session as unknown as { room: { connection: { close(code: number): void } } }
    room.connection.close(4010)
    await until('the drop', () => ada.statuses.at(-1) === 'disconnected')
    await until('the return', () => ada.statuses.at(-1) === 'connected', 10_000)
    expect([...bob.engine.remotePeers.keys()]).toEqual([adaId])

    const before = ada.engine.player.x
    ada.held.right = true
    await sleep(300)
    ada.held.right = false
    ada.held.left = true
    await sleep(500)
    ada.held.left = false
    await sleep(500)
    expect(ada.engine.player.x).not.toBe(before)
    expect([...bob.engine.remotePeers.values()][0]!.x).toBeCloseTo(ada.engine.player.x, 1)
    expect([...bob.engine.remotePeers.values()][0]!.away).toBe(false)
  }, 25_000)

  test('chat shows up for everyone under the name on the account', async () => {
    const { origin } = await startServer()
    const ada = await play(origin, await signIn(origin, 'ada'))
    const bob = await play(origin, await signIn(origin, 'bob'))
    ada.session.sendChat('  hello  ')
    const heard = () => bob.engine.chat.find((m) => m.text === 'hello')
    await until('Bob to hear it', () => heard() !== undefined)
    expect(JSON.stringify(heard())).toContain('ada')
    expect(JSON.stringify(bob.engine.chat)).not.toContain('guest:')
  })

  test('the same account joining again takes over, and the older window is told', async () => {
    const { origin } = await startServer()
    const token = await signIn(origin, 'ada')
    const older = await play(origin, token)
    const newer = await play(origin, token)
    await until('the older window to be told', () => older.refusals.length === 1)
    expect(newer.engine.remotePeers.size).toBe(0)
    newer.session.sendChat('still here')
    await until('the newer window to work', () => newer.engine.chat.some((m) => m.text === 'still here'))
  })

  test('public realm player counts follow who is in each world', async () => {
    const { origin } = await startServer()
    const empty = (await (await fetch(`${origin}/api/realms?mode=survival`)).json()) as {
      realms: Array<{ id: string; players: number }>
    }
    expect(empty.realms.find((realm) => realm.id === 'world-main')?.players).toBe(0)

    const ada = await play(origin, await signIn(origin, 'ada'), { worldId: 'world-main' })
    const bob = await play(origin, await signIn(origin, 'bob'), { worldId: 'world-crystal' })
    const live = (await (await fetch(`${origin}/api/realms?mode=survival`)).json()) as {
      realms: Array<{ id: string; players: number }>
    }
    expect(live.realms.find((realm) => realm.id === 'world-main')?.players).toBe(1)
    expect(live.realms.find((realm) => realm.id === 'world-crystal')?.players).toBe(1)
    expect(live.realms.find((realm) => realm.id === 'world-ember')?.players).toBe(0)

    ada.stop()
    bob.stop()
    const deadline = Date.now() + 5000
    let cleared = false
    while (Date.now() < deadline) {
      const after = (await (await fetch(`${origin}/api/realms?mode=survival`)).json()) as {
        realms: Array<{ id: string; players: number }>
      }
      if (after.realms.every((realm) => realm.players === 0)) {
        cleared = true
        break
      }
      await sleep(40)
    }
    expect(cleared).toBe(true)
  })

  test('players return by themselves after a server restart', async () => {
    const first = await startServer()
    const ada = await play(first.origin, await signIn(first.origin, 'ada'))
    const spot = { x: ada.engine.player.x, y: ada.engine.player.y }
    await first.stop()
    await until('the connection to drop', () => ada.statuses.at(-1) !== 'connected')
    await startServer(first.db, first.port)
    await until('Ada to be back', () => ada.statuses.at(-1) === 'connected', 25_000)
    await sleep(300)
    expect(Math.hypot(ada.engine.player.x - spot.x, ada.engine.player.y - spot.y)).toBeLessThan(2)
    ada.session.sendChat('back again')
    await until('chat to work', () => ada.engine.chat.some((m) => m.text === 'back again'))
  }, 35_000)
})
