import { describe, expect, test } from 'bun:test'
import { GameEngine } from '../src/game/engine'
import {
  applyXp,
  killsToAdvance,
  MAX_PLAYER_LEVEL,
  normalizeProgress,
  planeTravelNeedsLevel,
  requiredLevelForPlane,
  xpForHostileKill,
  xpToNext,
} from '../src/game/levels'
import { addItemToInventory } from '../src/game/recipes'
import { restoreWorld, snapshotWorld } from '../src/game/save'
import { TileId, type MobEntity, type MobKind, type PlaneId } from '../src/game/types'

function standOn(eng: GameEngine, plane: PlaneId, tx: number, ty: number): void {
  eng.player.plane = plane
  eng.player.x = tx * 16 + 8
  eng.player.y = ty * 16 + 8
}

function findTile(eng: GameEngine, plane: PlaneId, tile: TileId): { tx: number; ty: number } {
  for (let ty = 0; ty < 128; ty++) {
    for (let tx = 0; tx < 128; tx++) {
      if (eng.world.getTile(plane, tx, ty) === tile) return { tx, ty }
    }
  }
  throw new Error(`No tile ${tile} on plane ${plane}`)
}

function armStarsteel(eng: GameEngine): void {
  addItemToInventory(eng.player.inventory, 'starsteel_sword', 1)
  eng.player.hotbarIndex = eng.player.inventory.findIndex((item) => item.id === 'starsteel_sword')
}

function placeMob(
  eng: GameEngine,
  kind: MobKind,
  hostile: boolean,
  x = eng.player.x + 16,
  y = eng.player.y,
): MobEntity {
  const mob: MobEntity = {
    id: `test_${kind}_${eng.mobs.length}`,
    kind,
    plane: eng.player.plane,
    x,
    y,
    vx: 0,
    vy: 0,
    dir: 'left',
    hp: 1,
    maxHp: 1,
    level: 1,
    hostile,
    hurtTimer: 0,
    attackCooldown: 1,
    aiTimer: 1,
    moveDirX: 0,
    moveDirY: 0,
    animFrame: 0,
  }
  eng.mobs.push(mob)
  return mob
}

function strike(eng: GameEngine): void {
  eng.player.dir = 'right'
  eng.player.attackCooldown = 0
  eng.performPrimaryAction(eng.player)
}

describe('Experience and leveling', () => {
  test('later levels take more kills, and kill XP grows with player level', () => {
    expect(xpForHostileKill(1)).toBe(5)
    expect(xpForHostileKill(2)).toBe(7)
    expect(xpForHostileKill(3)).toBe(10)
    expect(xpForHostileKill(4)).toBe(14)
    expect(killsToAdvance(1)).toBe(10)
    expect(killsToAdvance(2)).toBe(15)
    expect(killsToAdvance(8)).toBe(45)
    expect(xpToNext(1)).toBe(50)
    expect(xpToNext(2)).toBe(105)
    expect(xpToNext(8)).toBe(1800)
    expect(xpToNext(MAX_PLAYER_LEVEL)).toBe(0)

    const first = applyXp(1, 0, 5)
    expect(first).toEqual({ level: 1, xp: 5, leveled: false })
    const up = applyXp(1, 45, 5)
    expect(up).toEqual({ level: 2, xp: 0, leveled: true })
    const atTwo = applyXp(2, 0, 7)
    expect(atTwo).toEqual({ level: 2, xp: 7, leveled: false })
    const capped = applyXp(9, 0, 50)
    expect(capped).toEqual({ level: 9, xp: 0, leveled: false })
    expect(normalizeProgress(undefined, undefined)).toEqual({ level: 1, xp: 0 })
  })

  test('hostile kills grant XP, animals and bosses do not', () => {
    const eng = new GameEngine({ seed: 11, includeBots: false, mode: 'creative' })
    armStarsteel(eng)
    eng.mobs.length = 0

    placeMob(eng, 'zombie', true)
    strike(eng)
    expect(eng.player.level).toBe(1)
    expect(eng.player.xp).toBe(5)

    placeMob(eng, 'sheep', false)
    strike(eng)
    expect(eng.player.xp).toBe(5)

    const boss = eng.bosses.find((b) => b.kind === 'frost_titan')!
    eng.player.plane = boss.plane
    eng.player.x = boss.x - 16
    eng.player.y = boss.y
    boss.hp = 1
    strike(eng)
    expect(boss.defeated).toBe(true)
    expect(eng.player.level).toBe(1)
    expect(eng.player.xp).toBe(5)
  })

  test('ten hostile kills raise a new player to level 2', () => {
    const eng = new GameEngine({ seed: 12, includeBots: false, mode: 'creative' })
    armStarsteel(eng)
    eng.mobs.length = 0
    for (let i = 0; i < 10; i++) {
      placeMob(eng, 'slime', true)
      strike(eng)
    }
    expect(eng.player.level).toBe(2)
    expect(eng.player.xp).toBe(0)

    placeMob(eng, 'slime', true)
    strike(eng)
    expect(eng.player.level).toBe(2)
    expect(eng.player.xp).toBe(7)
  })

  test('level and XP save with the world, and old saves start at level 1', () => {
    const eng = new GameEngine({
      seed: 13,
      includeBots: false,
      mode: 'survival',
      worldId: 'solo-survival',
    })
    eng.player.level = 4
    eng.player.xp = 20
    const save = JSON.parse(JSON.stringify(snapshotWorld(eng, 'survival.solo')))
    const back = new GameEngine({
      seed: 13,
      includeBots: false,
      mode: 'survival',
      worldId: 'solo-survival',
    })
    expect(restoreWorld(back, save)).toBe(true)
    expect(back.player.level).toBe(4)
    expect(back.player.xp).toBe(20)

    delete save.player.level
    delete save.player.xp
    const fresh = new GameEngine({
      seed: 13,
      includeBots: false,
      mode: 'survival',
      worldId: 'solo-survival',
    })
    expect(restoreWorld(fresh, save)).toBe(true)
    expect(fresh.player.level).toBe(1)
    expect(fresh.player.xp).toBe(0)
  })

  test('hostile mobs match the nearest player and grow tougher with that level', () => {
    const eng = new GameEngine({ seed: 14, includeBots: false, mode: 'survival' })
    const other = eng.addPlayer({ id: 'p2', handle: 'ally', displayName: 'Ally' })
    eng.player.level = 2
    other.actor.level = 7
    eng.player.x = 200
    eng.player.y = 200
    other.actor.x = 400
    other.actor.y = 200
    eng.mobs.length = 0

    const nearLow = placeMob(eng, 'zombie', true, 210, 200)
    const nearHigh = placeMob(eng, 'zombie', true, 390, 200)
    eng.syncMobLevels()

    expect(nearLow.level).toBe(2)
    expect(nearLow.maxHp).toBe(14 + 2 * 3)
    expect(nearHigh.level).toBe(7)
    expect(nearHigh.maxHp).toBe(14 + 7 * 3)

    nearHigh.hp = Math.round(nearHigh.maxHp / 2)
    const woundRatio = nearHigh.hp / nearHigh.maxHp
    other.actor.level = 8
    eng.syncMobLevels()
    expect(nearHigh.level).toBe(8)
    expect(nearHigh.maxHp).toBe(14 + 8 * 3)
    expect(nearHigh.hp).toBe(Math.round(nearHigh.maxHp * woundRatio))
  })

  test('deeper caves, the sky, and Abyss -5 need the matching player level', () => {
    expect(requiredLevelForPlane(-1)).toBe(1)
    expect(requiredLevelForPlane(-2)).toBe(2)
    expect(requiredLevelForPlane(-3)).toBe(3)
    expect(requiredLevelForPlane(-4)).toBe(4)
    expect(requiredLevelForPlane(-5)).toBe(9)
    expect(requiredLevelForPlane(1)).toBe(1)
    expect(requiredLevelForPlane(2)).toBe(5)
    expect(requiredLevelForPlane(3)).toBe(5)
    expect(planeTravelNeedsLevel(0, -1)).toBe(true)
    expect(planeTravelNeedsLevel(-2, -1)).toBe(false)
    expect(planeTravelNeedsLevel(1, 2)).toBe(true)
    expect(planeTravelNeedsLevel(2, 0)).toBe(false)

    const eng = new GameEngine({ seed: 21, includeBots: false, mode: 'survival' })
    const cave = eng.world.generated.landmarks.caveStairs
    standOn(eng, 0, cave.tx, cave.ty)
    expect(eng.tryPlaneTransitionAt(eng.player, cave.tx, cave.ty)).toBe(true)
    expect(eng.player.plane).toBe(-1)

    const down12 = findTile(eng, -1, TileId.STAIRS_DOWN)
    standOn(eng, -1, down12.tx, down12.ty)
    expect(eng.tryPlaneTransitionAt(eng.player, down12.tx, down12.ty)).toBe(false)
    expect(eng.player.plane).toBe(-1)

    eng.player.level = 2
    expect(eng.tryPlaneTransitionAt(eng.player, down12.tx, down12.ty)).toBe(true)
    expect(eng.player.plane).toBe(-2)

    const up12 = findTile(eng, -2, TileId.STAIRS_UP)
    standOn(eng, -2, up12.tx, up12.ty)
    eng.player.level = 1
    expect(eng.tryPlaneTransitionAt(eng.player, up12.tx, up12.ty)).toBe(true)
    expect(eng.player.plane).toBe(-1)

    const sky = eng.world.generated.landmarks.skyStairs
    eng.world.setTile(0, sky.tx, sky.ty + 1, TileId.GRASS)
    standOn(eng, 0, sky.tx, sky.ty + 1)
    eng.player.level = 4
    expect(eng.tryPlaneTransitionAt(eng.player, sky.tx, sky.ty)).toBe(false)
    expect(eng.player.plane).toBe(0)
    eng.player.level = 5
    expect(eng.tryPlaneTransitionAt(eng.player, sky.tx, sky.ty)).toBe(true)
    expect(eng.player.plane).toBe(2)

    const down45 = findTile(eng, -4, TileId.STAIRS_DOWN)
    standOn(eng, -4, down45.tx, down45.ty)
    eng.player.level = 8
    expect(eng.tryPlaneTransitionAt(eng.player, down45.tx, down45.ty)).toBe(false)
    expect(eng.player.plane).toBe(-4)
    eng.player.level = 9
    expect(eng.tryPlaneTransitionAt(eng.player, down45.tx, down45.ty)).toBe(true)
    expect(eng.player.plane).toBe(-5)
  })

  test('bots do not set hostile levels', () => {
    const eng = new GameEngine({ seed: 15, includeBots: true, mode: 'survival' })
    eng.player.level = 6
    eng.player.x = 200
    eng.player.y = 200
    for (const bot of eng.bots) {
      bot.x = 210
      bot.y = 200
      bot.plane = eng.player.plane
      bot.level = 1
    }
    eng.mobs.length = 0
    const mob = placeMob(eng, 'zombie', true, 210, 200)
    eng.syncMobLevels()
    expect(mob.level).toBe(6)
    expect(mob.maxHp).toBe(14 + 6 * 3)
  })
})
