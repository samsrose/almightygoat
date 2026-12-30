import { describe, expect, test } from 'bun:test'
import { findLocalPath } from '../src/game/bots'
import { GameEngine, type InputState } from '../src/game/engine'
import { addItemToInventory } from '../src/game/recipes'
import { TileId, WORLD_SIZE } from '../src/game/types'
import { getActiveTutorialStep } from '../src/ui/TutorialOverlay'

const IDLE: InputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  action: false,
  interact: false,
}

describe('Headless Multi-Bot Survival Simulation', () => {
  test('6 lifelike bot personalities chop wood, build a 2-story ladder cabin, mine caves, farm, trade & raid without stalling', () => {
    const eng = new GameEngine({ seed: 'bot-sim-1', includeBots: true })
    expect(eng.bots.length).toBe(6)

    // Run 140 seconds of headless 20 Hz simulation so builders can gather the higher recipe costs.
    for (let i = 0; i < 2800; i++) {
      eng.step(0.05, IDLE)
    }

    const kpis = eng.getBotKPIs()
    const builder = kpis.find((b) => b.role === 'builder')!
    const miner = kpis.find((b) => b.role === 'miner')!
    const farmer = kpis.find((b) => b.role === 'farmer')!

    // Homestead Builder chopped wood, crafted items, built floors/walls AND a Skyward Ladder to Plane +1!
    expect(builder.itemsCrafted).toBeGreaterThanOrEqual(2)
    expect(builder.floorsBuilt).toBeGreaterThanOrEqual(8)
    expect(builder.laddersBuilt).toBeGreaterThanOrEqual(1)
    expect(builder.highestPlane).toBeGreaterThanOrEqual(1)

    // Deep Miner descended into caves and mined ore/rock!
    expect(miner.deepestPlane).toBeLessThanOrEqual(-1)
    expect(miner.blocksMined).toBeGreaterThanOrEqual(1)

    // Farmer tilled & planted farmland!
    expect(farmer.floorsBuilt).toBeGreaterThanOrEqual(2)

    // Boss Raider co-op ally joins human when human ascends to Sky +2!
    eng.player.plane = 2
    eng.player.x = eng.world.generated.landmarks.airWizardSpawn.tx * 16 + 8
    eng.player.y = eng.world.generated.landmarks.airWizardSpawn.ty * 16 + 8
    for (let i = 0; i < 20; i++) eng.step(0.05, IDLE)
    const raiderBot = eng.bots.find((b) => b.botRole === 'raider')!
    expect(raiderBot.plane).toBe(2)

    // Wandering Trader executes player trade cleanly
    addItemToInventory(eng.player.inventory, 'wood', 10)
    expect(eng.executeTraderOffer('tr_arrows')).toBe(true)
    const traderKpi = eng.getBotKPIs().find((b) => b.role === 'trader')!
    expect(traderKpi.tradesCompleted).toBe(1)

    // All bots remain strictly inside bounds with finite coordinates
    for (const bot of eng.bots) {
      expect(Number.isFinite(bot.x)).toBe(true)
      expect(Number.isFinite(bot.y)).toBe(true)
      expect(bot.x).toBeGreaterThan(0)
      expect(bot.x).toBeLessThan(WORLD_SIZE * 16)
      expect(bot.y).toBeGreaterThan(0)
      expect(bot.y).toBeLessThan(WORLD_SIZE * 16)
    }

    // Bots emitted realistic contextual chat
    expect(eng.chat.some((c) => c.isBot)).toBe(true)
  })

  test('A* local pathfinding navigates around walls and 60 Hz steps snapshot interpolation coords', () => {
    const eng = new GameEngine({ seed: 'bot-path-1', includeBots: true })
    const baseTx = Math.floor(eng.player.x / 16)
    const baseTy = Math.floor(eng.player.y / 16)
    // Carve an open 7x7 clearing then erect a vertical wall blocking the straight line
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        eng.world.setTile(0, baseTx + dx, baseTy + dy, TileId.GRASS)
      }
    }
    for (let dy = -1; dy <= 1; dy++) {
      eng.world.setTile(0, baseTx, baseTy + dy, TileId.STONE_WALL)
    }

    const bot = eng.bots[0]
    bot.plane = 0
    const path = findLocalPath(eng.world, bot, baseTx - 2, baseTy, baseTx + 2, baseTy)
    expect(path.length).toBeGreaterThan(4)
    expect(path[path.length - 1]).toEqual({ tx: baseTx + 2, ty: baseTy })
    // Never steps through the stone wall!
    for (const wp of path) {
      expect(eng.world.getTile(0, wp.tx, wp.ty)).not.toBe(TileId.STONE_WALL)
    }

    // Step at 60 Hz moving right and confirm prevX snapshots smoothly behind x
    const startX = eng.player.x
    eng.world.setTile(0, baseTx + 1, baseTy, TileId.GRASS)
    eng.player.x = (baseTx - 2) * 16 + 8
    eng.player.y = baseTy * 16 + 8
    eng.step(1 / 60, { ...IDLE, right: true })
    expect(eng.player.prevX).toBeDefined()
    expect(eng.player.x).toBeGreaterThan(eng.player.prevX!)
    expect(eng.telemetry.distanceMoved).toBeGreaterThan(0)
    expect(startX).toBeGreaterThan(0)
  })

  test('peaceful Tutorial Island teaches all 6 resource steps without bots or hostiles', () => {
    let openedStation = ''
    const eng = new GameEngine({
      mode: 'tutorial',
      includeBots: true, // tutorial mode must always force bots OFF
      hooks: {
        onActorEvent: (_actor, event) => {
          if (event.type !== 'openStation') return
          openedStation = event.station
          eng.telemetry.openedCraft = true
        },
      },
    })

    // Peaceful Tutorial Island invariants: zero bots, zero bosses, zero hostiles, bright daylight
    expect(eng.bots.length).toBe(0)
    expect(eng.bosses.length).toBe(0)
    expect(eng.mobs.every((m) => !m.hostile)).toBe(true)
    for (let i = 0; i < 40; i++) eng.step(0.05, IDLE)
    expect(eng.dayTime01).toBe(0.2)

    // Step 1: starts at 'chop_wood' — chop nearby oak trees and collect drops via magnet
    expect(getActiveTutorialStep(eng).step?.id).toBe('chop_wood')
    const ptx = Math.floor(eng.player.x / 16)
    const pty = Math.floor(eng.player.y / 16)
    eng.world.setTile(0, ptx + 1, pty, TileId.TREE_OAK)
    eng.world.setTile(0, ptx + 1, pty - 1, TileId.TREE_OAK)
    for (const [tx, ty] of [
      [ptx + 1, pty],
      [ptx + 1, pty - 1],
    ]) {
      for (let i = 0; i < 6; i++) {
        eng.player.attackCooldown = 0
        eng.handleWorldClick(tx, ty, 'left')
      }
    }
    for (let i = 0; i < 40; i++) eng.step(1 / 60, IDLE)
    expect(eng.telemetry.tilesMined).toBeGreaterThanOrEqual(2)
    expect(getActiveTutorialStep(eng).step?.id).toBe('craft_planks')

    // Step 2: craft Wood Floor planks
    expect(eng.craftForPlayer('hand_wood_floor')).toBe(true)
    expect(getActiveTutorialStep(eng).step?.id).toBe('place_blocks')

    // Step 3: Right-click places 3 Wood Floor blocks on open grass
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'wood_floor_item')
    for (const [bx, by] of [
      [ptx - 1, pty],
      [ptx - 1, pty + 1],
      [ptx, pty + 1],
    ]) {
      eng.world.setTile(0, bx, by, TileId.GRASS)
      const preview = eng.getPlacementPreviewAt(bx, by)
      expect(preview.placeable).toBe(true)
      expect(preview.valid).toBe(true)
      eng.player.attackCooldown = 0
      expect(eng.handleWorldClick(bx, by, 'right')).toBe(true)
      expect(eng.world.getTile(0, bx, by)).toBe(TileId.WOOD_FLOOR)
    }
    expect(getActiveTutorialStep(eng).step?.id).toBe('mine_stone')

    // Step 4: Left-click Workbench opens station & crafting Rock Pickaxe completes step
    addItemToInventory(eng.player.inventory, 'wood', 5)
    addItemToInventory(eng.player.inventory, 'stone', 8)
    const wb = eng.world.furniture.find((f) => f.plane === 0 && f.type === 'workbench')!
    eng.player.x = (wb.tx - 1) * 16 + 8
    eng.player.y = wb.ty * 16 + 8
    expect(eng.handleWorldClick(wb.tx, wb.ty, 'right')).toBe(true)
    expect(openedStation).toBe('workbench')
    expect(eng.craftForPlayer('wb_rock_pick')).toBe(true)
    expect(getActiveTutorialStep(eng).step?.id).toBe('smelt_iron')

    // Step 5: descend to Tutorial Cave -1, collect ore, smelt Iron Bar at Furnace
    const cs = eng.world.generated.landmarks.caveStairs
    eng.player.x = (cs.tx - 1) * 16 + 8
    eng.player.y = cs.ty * 16 + 8
    expect(eng.handleWorldClick(cs.tx, cs.ty, 'right')).toBe(true)
    expect(eng.player.plane).toBe(-1)
    addItemToInventory(eng.player.inventory, 'coal', 2)
    addItemToInventory(eng.player.inventory, 'iron_ore', 3)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(getActiveTutorialStep(eng).step?.id).toBe('climb_roof')

    // Step 6: ascend to Surface, craft & place Skyward Ladder, climb to Roof +1
    expect(eng.handleWorldClick(cs.tx, cs.ty, 'right')).toBe(true)
    expect(eng.player.plane).toBe(0)
    addItemToInventory(eng.player.inventory, 'wood', 8)
    expect(eng.craftForPlayer('hand_ladder')).toBe(true)
    const ladTx = cs.tx - 2
    const ladTy = cs.ty
    eng.world.setTile(0, ladTx, ladTy, TileId.GRASS)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'ladder_item')
    eng.player.attackCooldown = 0
    expect(eng.handleWorldClick(ladTx, ladTy, 'right')).toBe(true)
    eng.player.hotbarIndex = 0
    eng.player.attackCooldown = 0
    expect(eng.handleWorldClick(ladTx, ladTy, 'right')).toBe(true)
    expect(eng.player.plane).toBe(1)
    expect(getActiveTutorialStep(eng).allDone).toBe(true)
  })

  test('Sky Arena Hard Rock ring blocks wall-clicking and solo survival starts without bots', () => {
    const eng = new GameEngine({ seed: 'sky-seal-1', mode: 'survival' })
    // Default survival open world has ZERO bots
    expect(eng.bots.length).toBe(0)

    const sky = eng.world.generated.landmarks.skyStairs
    // Confirm the Sky Arena stairs are surrounded by solid HARD_ROCK on all 4 cardinal sides
    expect(eng.world.getTile(0, sky.tx, sky.ty)).toBe(TileId.STAIRS_UP)
    expect(eng.world.getTile(0, sky.tx, sky.ty + 1)).toBe(TileId.HARD_ROCK)
    expect(eng.world.getTile(0, sky.tx, sky.ty - 1)).toBe(TileId.HARD_ROCK)
    expect(eng.world.getTile(0, sky.tx + 1, sky.ty)).toBe(TileId.HARD_ROCK)
    expect(eng.world.getTile(0, sky.tx - 1, sky.ty)).toBe(TileId.HARD_ROCK)

    // Stand just outside the south Hard Rock wall (2 tiles from stairs) and try clicking/interacting across the wall!
    eng.player.x = sky.tx * 16 + 8
    eng.player.y = (sky.ty + 2) * 16 + 8
    eng.player.dir = 'up'
    // Left-click hits the blocking Hard Rock wall (not the stairs behind it), right-click & transition are blocked!
    eng.handleWorldClick(sky.tx, sky.ty, 'left')
    expect(eng.player.plane).toBe(0)
    expect(eng.handleWorldClick(sky.tx, sky.ty, 'right')).toBe(false)
    expect(eng.tryPlaneTransitionAt(eng.player, sky.tx, sky.ty)).toBe(false)
    expect(eng.player.plane).toBe(0)

    // Wood Pickaxe cannot break HARD_ROCK
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'wood_pickaxe')
    eng.player.attackCooldown = 0
    eng.handleWorldClick(sky.tx, sky.ty + 1, 'left')
    expect(eng.world.getTile(0, sky.tx, sky.ty + 1)).toBe(TileId.HARD_ROCK)

    // Gem Pickaxe breaks the south Hard Rock seal, then stepping adjacent lets the player ascend to Sky +2!
    addItemToInventory(eng.player.inventory, 'gem_pickaxe', 1)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'gem_pickaxe')
    for (let i = 0; i < 12; i++) {
      eng.player.attackCooldown = 0
      eng.handleWorldClick(sky.tx, sky.ty + 1, 'left')
    }
    expect(eng.world.getTile(0, sky.tx, sky.ty + 1)).not.toBe(TileId.HARD_ROCK)

    // Step into the breached gap (cardinally adjacent to skyStairs). Sky +2 still needs level 5.
    eng.player.x = sky.tx * 16 + 8
    eng.player.y = (sky.ty + 1) * 16 + 8
    expect(eng.handleWorldClick(sky.tx, sky.ty, 'right')).toBe(false)
    expect(eng.player.plane).toBe(0)
    eng.player.level = 5
    expect(eng.handleWorldClick(sky.tx, sky.ty, 'right')).toBe(true)
    expect(eng.player.plane).toBe(2)
  })

  test('smart auto-tool switches to axe on trees and chunk border edits dirty adjacent chunks', () => {
    const eng = new GameEngine({ seed: 'autotool-chunk-1', includeBots: false })
    const ptx = Math.floor(eng.player.x / 16)
    const pty = Math.floor(eng.player.y / 16)
    eng.world.setTile(0, ptx + 1, pty, TileId.TREE_OAK)
    // Holding Wood Sword (slot 0), clicking tree auto-switches to Wood Axe!
    eng.player.hotbarIndex = 0
    eng.handleWorldClick(ptx + 1, pty, 'left')
    expect(eng.getEquippedItem(eng.player)?.id).toBe('wood_axe')

    // Editing a tile on chunk boundary x=16 dirties both chunk (1,0) and adjacent chunk (0,0)
    const prevAdjRev = eng.world.getChunkRevision(0, 0, 0)
    eng.world.setTile(0, 16, 4, TileId.WOOD_FLOOR)
    expect(eng.world.getChunkRevision(0, 1, 0)).toBeGreaterThan(prevAdjRev)
    expect(eng.world.getChunkRevision(0, 0, 0)).toBeGreaterThan(prevAdjRev)
  })
})
