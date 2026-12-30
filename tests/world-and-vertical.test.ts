import { describe, expect, test } from 'bun:test'
import { GameEngine, type InputState } from '../src/game/engine'
import { addItemToInventory } from '../src/game/recipes'
import { restoreWorld, snapshotWorld } from '../src/game/save'
import { PLANES, TileId } from '../src/game/types'

const IDLE: InputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  action: false,
  interact: false,
}

describe('9-Plane World Generation, Lighting & Vertical Building', () => {
  test('generates all 9 deterministic planes (-5..+3) with connected landmarks', () => {
    const a = new GameEngine({ seed: 'skyward-42', includeBots: false })
    const b = new GameEngine({ seed: 'skyward-42', includeBots: false })

    for (const p of PLANES) {
      expect(a.world.getTile(p, 64, 64)).toBe(b.world.getTile(p, 64, 64))
    }

    const lm = a.world.generated.landmarks
    expect(a.world.getTile(0, lm.caveStairs.tx, lm.caveStairs.ty)).toBe(TileId.STAIRS_DOWN)
    expect(a.world.getTile(-1, lm.caveStairs.tx, lm.caveStairs.ty)).toBe(TileId.STAIRS_UP)
    expect(a.world.getTile(0, lm.skyStairs.tx, lm.skyStairs.ty)).toBe(TileId.STAIRS_UP)
    expect(a.world.getTile(2, lm.skyStairs.tx, lm.skyStairs.ty)).toBe(TileId.STAIRS_DOWN)
    expect(a.world.getTile(0, lm.watchtowerLadder.tx, lm.watchtowerLadder.ty)).toBe(TileId.LADDER_UP)
    expect(a.world.getTile(1, lm.watchtowerLadder.tx, lm.watchtowerLadder.ty)).toBe(TileId.LADDER_DOWN)
  })

  test('cave darkness & dynamic lantern/torch lighting pools work properly', () => {
    const eng = new GameEngine({ seed: 99, includeBots: false })
    // Daylight on Surface is bright (0 darkness)
    expect(eng.world.computeDarknessAt(0, 64, 64, 0.2, [])).toBe(0)
    // Midnight on Surface without lights is dark
    expect(eng.world.computeDarknessAt(0, 20, 20, 0.8, [])).toBeGreaterThan(0.55)

    // Cave -1 far from lights is dark
    const darkFar = eng.world.computeDarknessAt(-1, 12, 12, 0.2, [])
    expect(darkFar).toBeGreaterThan(0.7)

    // Holding a Lantern carves a bright circular pool right around the player
    const litNear = eng.world.computeDarknessAt(-1, 12, 12, 0.2, [
      { tx: 12, ty: 12, radius: 6.2 },
    ])
    expect(litNear).toBeLessThan(0.15)
  })

  test('placing Skyward Ladders builds Plane +1 landing deck, climbs 0 <-> +1 <-> +2, and expands over VOID', () => {
    const eng = new GameEngine({ seed: 77, includeBots: false })
    const tx = 64
    const ty = 65
    eng.world.setTile(0, tx, ty, TileId.GRASS)
    eng.world.setTile(1, tx, ty, TileId.VOID)
    eng.world.setTile(1, tx + 1, ty, TileId.VOID)

    addItemToInventory(eng.player.inventory, 'ladder_item', 3)
    addItemToInventory(eng.player.inventory, 'wood_floor_item', 6)
    addItemToInventory(eng.player.inventory, 'railing_item', 4)

    // Place ladder on Surface (Plane 0)
    expect(eng.placeTileItem(eng.player, 'ladder_item', tx, ty)).toBe(true)
    expect(eng.world.getTile(0, tx, ty)).toBe(TileId.LADDER_UP)
    expect(eng.world.getTile(1, tx, ty)).toBe(TileId.LADDER_DOWN)
    expect(eng.world.getTile(1, tx + 1, ty)).toBe(TileId.WOOD_FLOOR)

    // Climb up to Plane +1
    eng.player.x = tx * 16 + 8
    eng.player.y = ty * 16 + 8
    expect(eng.tryPlaneTransitionAt(eng.player, tx, ty)).toBe(true)
    expect(eng.player.plane).toBe(1)

    // Expand elevated floor & railing out over VOID on Plane +1
    expect(eng.world.getTile(1, tx + 2, ty)).toBe(TileId.VOID)
    expect(eng.placeTileItem(eng.player, 'wood_floor_item', tx + 2, ty)).toBe(true)
    expect(eng.world.getTile(1, tx + 2, ty)).toBe(TileId.WOOD_FLOOR)

    expect(eng.placeTileItem(eng.player, 'railing_item', tx + 3, ty)).toBe(true)
    expect(eng.world.getTile(1, tx + 3, ty)).toBe(TileId.RAILING)

    // Place a 2nd ladder on Plane +1 to climb all the way to Sky Plane +2!
    expect(eng.placeTileItem(eng.player, 'ladder_item', tx + 2, ty)).toBe(true)
    expect(eng.world.getTile(1, tx + 2, ty)).toBe(TileId.LADDER_UP)
    expect(eng.world.getTile(2, tx + 2, ty)).toBe(TileId.LADDER_DOWN)
    expect(eng.tryPlaneTransitionAt(eng.player, tx + 2, ty)).toBe(false)
    expect(eng.player.plane).toBe(1)
    eng.player.level = 5
    expect(eng.tryPlaneTransitionAt(eng.player, tx + 2, ty)).toBe(true)
    expect(eng.player.plane).toBe(2)

    // Climb cleanly back down +2 -> +1 -> 0
    expect(eng.tryPlaneTransitionAt(eng.player, tx + 2, ty)).toBe(true)
    expect(eng.player.plane).toBe(1)
    expect(eng.tryPlaneTransitionAt(eng.player, tx, ty)).toBe(true)
    expect(eng.player.plane).toBe(0)
  })

  test('elevated archery from Plane +1 railing fires downward arrows hitting zombies on Plane 0 below', () => {
    const eng = new GameEngine({ seed: 77, includeBots: false })
    const lm = eng.world.generated.landmarks
    // Put player on starter watchtower Plane +1 right next to the east railing
    const rx = lm.watchtowerLadder.tx + 2
    const ry = lm.watchtowerLadder.ty
    eng.player.plane = 1
    eng.player.x = (rx - 1) * 16 + 8
    eng.player.y = ry * 16 + 8
    eng.player.dir = 'right'
    expect(eng.world.getTile(1, rx, ry)).toBe(TileId.RAILING)

    // Place a zombie directly east on Surface Plane 0 below the battlements!
    const zombie = {
      id: 'z_test',
      kind: 'zombie' as const,
      plane: 0 as const,
      x: (rx + 2) * 16 + 8,
      y: ry * 16 + 8,
      vx: 0,
      vy: 0,
      dir: 'left' as const,
      hp: 15,
      maxHp: 15,
      level: 1,
      hostile: true,
      hurtTimer: 0,
      attackCooldown: 1,
      aiTimer: 1,
      moveDirX: 0,
      moveDirY: 0,
      animFrame: 0,
    }
    eng.mobs.push(zombie)

    // Equip bow & fire!
    const bowIdx = eng.player.inventory.findIndex((it) => it.id === 'wood_bow')
    expect(bowIdx).toBeGreaterThanOrEqual(0)
    eng.player.hotbarIndex = bowIdx
    expect(eng.performPrimaryAction(eng.player)).toBe(true)

    const arrow = eng.projectiles[eng.projectiles.length - 1]
    expect(arrow).toBeDefined()
    expect(arrow.plane).toBe(1)
    expect(arrow.targetPlane).toBe(0)

    // Simulate until arrow reaches zombie on Plane 0
    for (let i = 0; i < 20; i++) eng.step(0.05, IDLE)
    expect(zombie.hp).toBeLessThan(15)
  })

  test('stamina drains on swings and regenerates smoothly when resting', () => {
    const eng = new GameEngine({ seed: 12, includeBots: false })
    eng.player.hotbarIndex = 0 // wood_sword
    const before = eng.player.stamina
    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.player.stamina).toBeLessThan(before)
    for (let i = 0; i < 40; i++) eng.step(0.05, IDLE)
    expect(eng.player.stamina).toBeCloseTo(before, 1)
  })

  test('unstuck teleports the player two tiles to the right', () => {
    const eng = new GameEngine({ seed: 12, includeBots: false })
    eng.player.x = 200
    eng.player.y = 180
    expect(eng.unstuck(eng.player)).toBe(true)
    expect(eng.player.x).toBe(232)
    expect(eng.player.y).toBe(180)

    expect(eng.player.unstuckCooldown).toBe(600)
    expect(eng.unstuck(eng.player)).toBe(false)
    expect(eng.player.x).toBe(232)

    eng.player.unstuckCooldown = 0
    eng.player.x = 128 * 16 - 20
    eng.unstuck(eng.player)
    expect(eng.player.x).toBe(128 * 16 - 12)

    eng.player.alive = false
    eng.player.unstuckCooldown = 0
    eng.player.x = 200
    expect(eng.unstuck(eng.player)).toBe(false)
    expect(eng.player.x).toBe(200)
  })

  test('unstuck cooldown counts down and saves with the world', () => {
    const eng = new GameEngine({
      seed: 12,
      includeBots: false,
      mode: 'survival',
      worldId: 'solo-survival',
    })
    eng.player.x = 200
    expect(eng.unstuck(eng.player)).toBe(true)
    for (let i = 0; i < 20; i++) eng.step(0.05, IDLE)
    expect(eng.player.unstuckCooldown).toBeGreaterThan(598)
    expect(eng.player.unstuckCooldown).toBeLessThan(600)

    const save = JSON.parse(JSON.stringify(snapshotWorld(eng, 'survival.solo')))
    const back = new GameEngine({
      seed: 12,
      includeBots: false,
      mode: 'survival',
      worldId: 'solo-survival',
    })
    expect(restoreWorld(back, save)).toBe(true)
    expect(back.player.unstuckCooldown).toBeGreaterThan(598)
  })

  test('full hunger regenerates 0.5 hp every second', () => {
    const eng = new GameEngine({ seed: 12, includeBots: false, mode: 'survival' })
    eng.mobs.length = 0
    eng.player.hp = 10
    eng.player.hunger = eng.player.maxHunger
    for (let i = 0; i < 20; i++) eng.step(0.05, IDLE)
    expect(eng.player.hp).toBeCloseTo(10.5, 5)
    for (let i = 0; i < 20; i++) eng.step(0.05, IDLE)
    expect(eng.player.hp).toBeCloseTo(11, 5)
  })

  test('health does not regenerate when a hunger icon is empty', () => {
    const eng = new GameEngine({ seed: 12, includeBots: false, mode: 'survival' })
    eng.mobs.length = 0
    eng.player.hp = 10
    eng.player.hunger = 9
    for (let i = 0; i < 40; i++) eng.step(0.05, IDLE)
    expect(eng.player.hp).toBe(10)
  })
})
