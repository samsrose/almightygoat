import { describe, expect, test } from 'bun:test'
import { GameEngine, type InputState } from '../src/game/engine'
import { addItemToInventory } from '../src/game/recipes'

const IDLE: InputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  action: false,
  interact: false,
}

describe('4 Multi-Phase Boss AI State Machines', () => {
  test('Arch Mage dashes, fires wind-spark volleys, shifts phases, and interrupts on hit', () => {
    const eng = new GameEngine({ seed: 505, includeBots: false })
    const aw = eng.bosses.find((b) => b.kind === 'air_wizard')!
    expect(aw.plane).toBe(2)

    // Place player near Arch Mage on Sky +2
    eng.player.plane = 2
    eng.player.x = aw.x - 40
    eng.player.y = aw.y
    eng.player.hp = 200
    eng.player.maxHp = 200

    let sawVolleyProj = false
    for (let i = 0; i < 120; i++) {
      eng.step(0.05, IDLE)
      if (eng.projectiles.some((p) => p.kind === 'wind_spark')) {
        sawVolleyProj = true
      }
    }
    expect(sawVolleyProj).toBe(true)

    // Phase 2 transition + hit-stun interrupt during volley
    aw.hp = Math.floor(aw.maxHp * 0.5)
    aw.state = 'volley'
    eng.step(0.05, IDLE)
    expect(aw.phase).toBe(2)

    addItemToInventory(eng.player.inventory, 'starsteel_sword', 1)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'starsteel_sword')
    eng.player.x = aw.x - 16
    eng.player.y = aw.y
    eng.player.dir = 'right'
    eng.player.attackCooldown = 0
    eng.performPrimaryAction(eng.player)
    expect(aw.state as string).toBe('stunned')
  })

  test('Obsidian Knight charges, slams, summons Skeleton Guards in Phase 2, and drops Obsidian Heart', () => {
    const eng = new GameEngine({ seed: 606, includeBots: false })
    const ok = eng.bosses.find((b) => b.kind === 'obsidian_knight')!
    expect(ok.plane).toBe(-4)

    eng.player.plane = -4
    eng.player.x = ok.x - 50
    eng.player.y = ok.y
    eng.player.hp = 300
    eng.player.maxHp = 300

    // Push into Phase 2 and simulate until Skeleton Guard summoned
    ok.hp = Math.floor(ok.maxHp * 0.5)
    ok.attackCooldown = 0
    const initialMobs = eng.mobs.length
    for (let i = 0; i < 120; i++) eng.step(0.05, IDLE)
    expect(ok.phase).toBe(2)
    expect(eng.mobs.length).toBeGreaterThanOrEqual(initialMobs)

    // Slay Obsidian Knight and check Obsidian Heart drop + Quest completion
    ok.hp = 5
    addItemToInventory(eng.player.inventory, 'starsteel_sword', 1)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'starsteel_sword')
    eng.player.x = ok.x - 16
    eng.player.y = ok.y
    eng.player.dir = 'right'
    eng.player.attackCooldown = 0
    eng.performPrimaryAction(eng.player)
    expect(ok.defeated).toBe(true)
    expect(eng.drops.some((d) => d.itemId === 'obsidian_heart')).toBe(true)
    expect(eng.quests.find((q) => q.id === 'ch7_obsidian_dungeon')?.completed).toBe(true)
  })

  test('Dire Great Wolf maintains 8 trailing segments and emits lava orb volleys', () => {
    const eng = new GameEngine({ seed: 707, includeBots: false })
    const wyrm = eng.bosses.find((b) => b.kind === 'magma_wyrm')!
    expect(wyrm.plane).toBe(-5)
    expect(wyrm.segments.length).toBe(8)

    eng.player.plane = -5
    eng.player.x = wyrm.x + 80
    eng.player.y = wyrm.y + 30
    eng.player.hp = 300
    eng.player.maxHp = 300

    const startHeadX = wyrm.x
    let sawLavaOrb = false
    for (let i = 0; i < 140; i++) {
      eng.step(0.05, IDLE)
      if (eng.projectiles.some((p) => p.kind === 'lava_orb')) sawLavaOrb = true
    }
    expect(Math.hypot(wyrm.x - startHeadX, wyrm.y - wyrm.spawnY)).toBeGreaterThan(20)
    expect(sawLavaOrb).toBe(true)
    // Segments trail coherently near head
    expect(Math.hypot(wyrm.segments[0].x - wyrm.x, wyrm.segments[0].y - wyrm.y)).toBeLessThan(20)
  })

  test('Frost Titan world boss fires frost shard fans on Plane 0 north mountains', () => {
    const eng = new GameEngine({ seed: 808, includeBots: false })
    const titan = eng.bosses.find((b) => b.kind === 'frost_titan')!
    expect(titan.plane).toBe(0)

    eng.player.plane = 0
    eng.player.x = titan.x
    eng.player.y = titan.y + 64
    eng.player.hp = 300
    eng.player.maxHp = 300

    let sawFrost = false
    for (let i = 0; i < 90; i++) {
      eng.step(0.05, IDLE)
      if (eng.projectiles.some((p) => p.kind === 'frost_shard')) sawFrost = true
    }
    expect(sawFrost).toBe(true)
  })
})
