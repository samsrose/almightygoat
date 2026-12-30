import { describe, expect, test } from 'bun:test'
import { GameEngine } from '../src/game/engine'
import { BOARDS } from '../src/game/leaderboards'
import { emptyProfile, mergeProfiles } from '../src/game/profile'
import { restoreWorld, snapshotWorld, slotFor } from '../src/game/save'
import { TileId } from '../src/game/types'
import type { ServerEnv } from '../src/server/api/index'
import { createTestApi, createTestDatabase, serveTestSite } from './support/server'

const ORIGIN = 'http://127.0.0.1:5189'

function setup(startMs = 1_800_000_000_000) {
  let clock = startMs
  const app = createTestApi({ nowMs: () => clock })
  const env: ServerEnv = {
    APP_ORIGIN: ORIGIN,
    db: createTestDatabase(),
    serveSite: serveTestSite,
  }
  const call = async (
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; raw?: string } = {},
  ) => {
    const headers: Record<string, string> = { Origin: ORIGIN }
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`
    if (opts.body !== undefined || opts.raw !== undefined) headers['Content-Type'] = 'application/json'
    const res = await app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      }),
      env,
    )
    return { status: res.status, json: (await res.json().catch(() => null)) as any }
  }
  const guest = async (handle: string, token?: string) => {
    const res = await call('POST', '/api/session', { token, body: { handle, displayName: handle } })
    expect(res.status).toBe(200)
    return res.json as { token: string; playerId: string; handle: string; displayName: string }
  }
  return {
    call,
    guest,
    advance: (ms: number) => {
      clock += ms
    },
  }
}

describe('leaderboard submissions', () => {
  test('every board starts empty: no seeded, sample or bot rows', async () => {
    const { call } = setup()
    for (const board of BOARDS) {
      const res = await call('GET', `/api/leaderboard?board=${board.id}`)
      expect(res.status).toBe(200)
      expect(res.json.entries).toEqual([])
      expect(res.json.self).toBeNull()
    }
  })

  test('refuses unknown boards, anonymous players and out-of-range values', async () => {
    const { call, guest } = setup()
    const a = await guest('Bounds')
    expect((await call('POST', '/api/leaderboard', { body: { board: 'global', score: 10 } })).status).toBe(401)
    expect((await call('POST', '/api/leaderboard', { token: a.token, body: { board: 'speed', score: 10 } })).status).toBe(400)
    expect((await call('GET', '/api/leaderboard?board=speed')).status).toBe(400)
    const bad: Array<[string, unknown]> = [
      ['global', -5],
      ['global', 0],
      ['global', 12.5],
      ['global', '900'],
      ['global', 2_000_001],
      ['score_rush', 60_001],
      ['bosses', 5],
      ['depth', 6],
      ['days', 20_001],
    ]
    for (const [board, score] of bad) {
      const res = await call('POST', '/api/leaderboard', { token: a.token, body: { board, score } })
      expect(res.status).toBe(400)
    }
    for (const [board, score] of [['bosses', 4], ['depth', 5], ['days', 3], ['score_rush', 1200]] as const) {
      const res = await call('POST', '/api/leaderboard', { token: a.token, body: { board, score } })
      expect(res.status).toBe(200)
    }
    const depth = await call('GET', '/api/leaderboard?board=depth', { token: a.token })
    expect(depth.json.entries).toEqual([{ rank: 1, handle: 'Bounds', displayName: 'Bounds', score: 5, isYou: true }])
  })

  test("keeps each player's best and ranks players against each other", async () => {
    const { call, guest } = setup()
    const a = await guest('HostA')
    const b = await guest('GuestB')
    let best = 0
    for (const score of [400, 150, 900, 300]) {
      best = Math.max(best, score)
      const res = await call('POST', '/api/leaderboard', { token: a.token, body: { board: 'global', score } })
      expect(res.status).toBe(200)
      expect(res.json.best).toBe(best)
    }
    await call('POST', '/api/leaderboard', { token: b.token, body: { board: 'global', score: 650 } })

    const board = await call('GET', '/api/leaderboard?board=global', { token: b.token })
    expect(board.json.entries).toEqual([
      { rank: 1, handle: 'HostA', displayName: 'HostA', score: 900, isYou: false },
      { rank: 2, handle: 'GuestB', displayName: 'GuestB', score: 650, isYou: true },
    ])
    expect(board.json.self).toEqual({ rank: 2, score: 650 })

    const anonymous = await call('GET', '/api/leaderboard?board=global')
    expect(anonymous.json.entries.map((e: { handle: string }) => e.handle)).toEqual(['HostA', 'GuestB'])
    expect(anonymous.json.self).toBeNull()
  })

  test('returns at most 10 names even when a larger limit is requested', async () => {
    const { call, guest } = setup()
    for (let i = 1; i <= 12; i++) {
      const player = await guest(`Rank${String(i).padStart(2, '0')}`)
      const posted = await call('POST', '/api/leaderboard', {
        token: player.token,
        body: { board: 'global', score: i * 10 },
      })
      expect(posted.status).toBe(200)
    }
    const board = await call('GET', '/api/leaderboard?board=global&limit=50')
    expect(board.status).toBe(200)
    expect(board.json.entries).toHaveLength(10)
    expect(board.json.entries.map((e: { handle: string }) => e.handle)).toEqual([
      'Rank12',
      'Rank11',
      'Rank10',
      'Rank09',
      'Rank08',
      'Rank07',
      'Rank06',
      'Rank05',
      'Rank04',
      'Rank03',
    ])
  })

  test('rate limits a flood of submissions', async () => {
    const { call, guest, advance } = setup()
    const a = await guest('Flood')
    let refused = 0
    for (let i = 1; i <= 35; i++) {
      const res = await call('POST', '/api/leaderboard', { token: a.token, body: { board: 'global', score: i } })
      if (res.status === 429) refused++
    }
    expect(refused).toBe(5)
    advance(61_000)
    const later = await call('POST', '/api/leaderboard', { token: a.token, body: { board: 'global', score: 99 } })
    expect(later.status).toBe(200)
  })
})

describe('identity and progress storage', () => {
  test('a returning guest keeps the same player id, and a rename keeps the typed case', async () => {
    const { guest, call } = setup()
    const first = await guest('crafter_1234')
    const again = await guest('HostA', first.token)
    expect(again.playerId).toBe(first.playerId)
    expect(again.handle).toBe('HostA')
    const fresh = await guest('Someone')
    expect(fresh.playerId).not.toBe(first.playerId)

    await call('POST', '/api/leaderboard', { token: again.token, body: { board: 'days', score: 7 } })
    const board = await call('GET', '/api/leaderboard?board=days')
    expect(board.json.entries[0].handle).toBe('HostA')
  })

  test('profile saves and loads, and a stale copy cannot lower it', async () => {
    const { guest, call } = setup()
    const a = await guest('Saver')
    expect((await call('GET', '/api/profile', { token: a.token })).json.profile).toBeNull()

    const profile = emptyProfile()
    profile.tutorialDone = true
    profile.bests.global = 1200
    profile.bests.depth = 3
    profile.bossesDefeated = ['air_wizard']
    profile.settings = { theme: 'light', muted: true, music: false, at: 10 }
    profile.worlds['survival.solo'] = { day: 4, score: 1200, plane: -3, playSec: 900, savedAt: 5 }
    const saved = await call('POST', '/api/profile', { token: a.token, body: profile })
    expect(saved.status).toBe(200)

    const stale = emptyProfile()
    stale.bests.global = 300
    stale.worlds['survival.solo'] = { day: 1, score: 300, plane: 0, playSec: 100, savedAt: 9 }
    stale.worlds['creative.solo'] = { day: 0, score: 0, plane: 1, playSec: 20, savedAt: 9 }
    await call('POST', '/api/profile', { token: a.token, body: stale })

    const loaded = (await call('GET', '/api/profile', { token: a.token })).json.profile
    expect(loaded.tutorialDone).toBe(true)
    expect(loaded.bests.global).toBe(1200)
    expect(loaded.bests.depth).toBe(3)
    expect(loaded.bests.bosses).toBe(1)
    expect(loaded.bossesDefeated).toEqual(['air_wizard'])
    expect(loaded.settings).toEqual({ theme: 'light', muted: true, music: false, at: 10 })
    expect(loaded.worlds['survival.solo'].playSec).toBe(900)
    expect(loaded.worlds['creative.solo'].playSec).toBe(20)

    expect((await call('POST', '/api/profile', { token: a.token, raw: '{"x":"' + 'a'.repeat(20_000) + '"}' })).status).toBe(413)
  })

  test('world saves round-trip, refuse rollbacks and delete cleanly', async () => {
    const { guest, call } = setup()
    const a = await guest('Builder')
    const b = await guest('Other')
    const save = { v: 1, slot: 'survival.solo', playSec: 600, day: 3, tiles: 'AAAA' }

    expect((await call('PUT', '/api/save/survival.solo', { body: save })).status).toBe(401)
    expect((await call('PUT', '/api/save/../etc', { token: a.token, body: save })).status).toBe(404)
    expect((await call('PUT', '/api/save/hacker.solo', { token: a.token, body: save })).status).toBe(400)
    expect((await call('PUT', '/api/save/creative.solo', { token: a.token, body: save })).status).toBe(400)

    expect((await call('PUT', '/api/save/survival.solo', { token: a.token, body: save })).json.stored).toBe(true)
    expect((await call('GET', '/api/save/survival.solo', { token: a.token })).json.save).toEqual(save)
    expect((await call('GET', '/api/save/survival.solo', { token: b.token })).json.save).toBeNull()

    const older = { ...save, playSec: 100, day: 0 }
    expect((await call('PUT', '/api/save/survival.solo', { token: a.token, body: older })).json.stored).toBe(false)
    expect((await call('GET', '/api/save/survival.solo', { token: a.token })).json.save.day).toBe(3)

    const profile = emptyProfile()
    profile.worlds['survival.solo'] = { day: 3, score: 10, plane: 0, playSec: 600, savedAt: 1 }
    await call('POST', '/api/profile', { token: a.token, body: profile })
    expect((await call('DELETE', '/api/save/survival.solo', { token: a.token })).status).toBe(200)
    expect((await call('GET', '/api/save/survival.solo', { token: a.token })).json.save).toBeNull()
    expect((await call('GET', '/api/profile', { token: a.token })).json.profile.worlds).toEqual({})

    const big = { ...save, tiles: 'A'.repeat(700_000) }
    expect((await call('PUT', '/api/save/survival.solo', { token: a.token, body: big })).status).toBe(413)
  })
})

describe('world save snapshots', () => {
  test('a solo world comes back with its tiles, furniture, inventory, quests and clock', () => {
    const make = () => new GameEngine({ worldId: 'solo-survival', mode: 'survival', seed: 'solo-survival' })
    const eng = make()
    const slot = slotFor(eng.mode, eng.worldId)!
    expect(slot).toBe('survival.solo')

    eng.world.setTile(0, 10, 12, TileId.WOOD_FLOOR)
    eng.world.setTile(-3, 100, 90, TileId.STONE_WALL)
    eng.world.setTile(2, 127, 127, TileId.TORCH_TILE)
    eng.world.addFurniture({ id: 'f_9', type: 'chest', plane: 0, tx: 11, ty: 12, hp: 40, maxHp: 40, chestItems: [{ id: 'coal', count: 7 }] })
    eng.player.inventory.push({ id: 'iron_bar', count: 5 })
    eng.player.score = 4321
    eng.player.plane = -1
    eng.player.x = 400
    eng.player.y = 500
    eng.quests[0].progress = 2
    eng.bosses.find((bb) => bb.kind === 'air_wizard')!.defeated = true
    eng.day = 6
    eng.telemetry.deepestPlaneReached = -2
    eng.playSec = 50

    const save = JSON.parse(JSON.stringify(snapshotWorld(eng, slot)))
    const back = make()
    expect(restoreWorld(back, save)).toBe(true)
    expect(back.world.getTile(0, 10, 12)).toBe(TileId.WOOD_FLOOR)
    expect(back.world.getTile(-3, 100, 90)).toBe(TileId.STONE_WALL)
    expect(back.world.getTile(2, 127, 127)).toBe(TileId.TORCH_TILE)
    const chest = back.world.furniture.find((f) => f.type === 'chest' && f.tx === 11)
    expect(chest?.chestItems).toEqual([{ id: 'coal', count: 7 }])
    expect(back.player.inventory.find((it) => it.id === 'iron_bar')?.count).toBe(5)
    expect(back.player.score).toBe(4321)
    expect([back.player.plane, back.player.x, back.player.y]).toEqual([-1, 400, 500])
    expect(back.quests[0].progress).toBe(2)
    expect(back.bosses.find((bb) => bb.kind === 'air_wizard')!.defeated).toBe(true)
    expect(back.day).toBe(6)
    expect(back.telemetry.deepestPlaneReached).toBe(-2)
    expect(back.playSec).toBeGreaterThanOrEqual(50)

    // A different world (another seed or mode) never takes this save.
    expect(restoreWorld(new GameEngine({ worldId: 'solo-creative', mode: 'creative' }), save)).toBe(false)
  })

  test('profiles merge to the better of both sides', () => {
    const a = emptyProfile()
    a.bests.global = 50
    a.bossesDefeated = ['air_wizard']
    const b = emptyProfile()
    b.bests.global = 20
    b.bests.days = 9
    b.bossesDefeated = ['magma_wyrm']
    b.tutorialDone = true
    const m = mergeProfiles(a, b)
    expect(m.bests.global).toBe(50)
    expect(m.bests.days).toBe(9)
    expect(m.bests.bosses).toBe(2)
    expect(m.tutorialDone).toBe(true)
    expect(mergeProfiles(m, a)).toEqual(m)
  })
})
