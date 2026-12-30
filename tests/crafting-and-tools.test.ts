import { describe, expect, test } from 'bun:test'
import { GameEngine } from '../src/game/engine'
import { addItemToInventory, countItem, RECIPES } from '../src/game/recipes'
import { TileId, type StationType } from '../src/game/types'

describe('Crafting Stations, Tool Tiers, Power Glove, Boats & Farming', () => {
  test('every crafting station has working recipes through Starsteel tier', () => {
    const stations: StationType[] = [
      'hand',
      'workbench',
      'furnace',
      'oven',
      'anvil',
      'enchanter',
      'loom',
    ]
    for (const st of stations) {
      const list = RECIPES.filter((r) => r.station === st)
      expect(list.length).toBeGreaterThanOrEqual(3)
    }

    const eng = new GameEngine({ seed: 101, includeBots: false })
    // Give full progression ingredients and verify Wood -> Rock -> Iron -> Gold -> Gem -> Obsidian -> Starsteel
    addItemToInventory(eng.player.inventory, 'wood', 50)
    addItemToInventory(eng.player.inventory, 'stone', 50)
    addItemToInventory(eng.player.inventory, 'coal', 60)
    addItemToInventory(eng.player.inventory, 'iron_ore', 30)
    addItemToInventory(eng.player.inventory, 'gold_ore', 20)
    addItemToInventory(eng.player.inventory, 'lapis', 12)
    addItemToInventory(eng.player.inventory, 'gem', 24)
    addItemToInventory(eng.player.inventory, 'obsidian_shard', 30)
    addItemToInventory(eng.player.inventory, 'thunder_crystal', 16)
    addItemToInventory(eng.player.inventory, 'wheat', 16)
    addItemToInventory(eng.player.inventory, 'apple', 10)
    addItemToInventory(eng.player.inventory, 'string', 10)

    expect(eng.craftForPlayer('hand_workbench')).toBe(true)
    expect(eng.craftForPlayer('wb_furnace')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_iron_bar')).toBe(true)
    expect(eng.craftForPlayer('wb_anvil')).toBe(true)
    expect(eng.craftForPlayer('an_iron_pick')).toBe(true)
    expect(eng.craftForPlayer('fn_gold_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_gold_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_gold_bar')).toBe(true)
    expect(eng.craftForPlayer('an_gold_sword')).toBe(true)
    expect(eng.craftForPlayer('an_gem_pick')).toBe(true)
    expect(eng.craftForPlayer('an_obsidian_sword')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_mythril_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_starsteel_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_starsteel_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_starsteel_bar')).toBe(true)
    expect(eng.craftForPlayer('fn_starsteel_bar')).toBe(true)
    expect(eng.craftForPlayer('an_starsteel_sword')).toBe(true)
    expect(eng.craftForPlayer('ov_apple_pie')).toBe(true)
    expect(eng.craftForPlayer('en_health')).toBe(true)
    expect(eng.craftForPlayer('lm_cloth')).toBe(true)

    expect(countItem(eng.player.inventory, 'starsteel_sword')).toBe(1)
    expect(countItem(eng.player.inventory, 'apple_pie')).toBe(1)
    expect(countItem(eng.player.inventory, 'potion_health')).toBeGreaterThanOrEqual(2)
  })

  test('Power Glove picks up and relocates chests preserving items with 0 stamina cost', () => {
    const eng = new GameEngine({ seed: 202, includeBots: false })
    const chest = eng.world.furniture.find((f) => f.type === 'chest' && f.plane === 0)!
    expect(chest).toBeDefined()
    const origTx = chest.tx
    const origTy = chest.ty
    const origItems = chest.chestItems?.length ?? 0

    // Stand directly south of chest facing north with Power Glove equipped
    eng.player.x = origTx * 16 + 8
    eng.player.y = (origTy + 1) * 16 + 8
    eng.player.dir = 'up'
    const gloveIdx = eng.player.inventory.findIndex((i) => i.id === 'power_glove')
    eng.player.hotbarIndex = gloveIdx
    const stamBefore = eng.player.stamina

    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.player.carryingFurniture?.id).toBe(chest.id)
    expect(eng.player.stamina).toBe(stamBefore) // Classic Minicraft+: 0 stamina!
    expect(eng.world.getFurnitureAt(0, origTx, origTy)).toBeUndefined()

    // Move one tile right and place chest down
    eng.player.attackCooldown = 0
    eng.player.x += 16
    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.player.carryingFurniture).toBeNull()
    const relocated = eng.world.getFurnitureAt(0, origTx + 1, origTy)
    expect(relocated?.id).toBe(chest.id)
    expect(relocated?.chestItems?.length).toBe(origItems)
  })

  test('Player can swim freely across water & deep water, sprint-swim faster, and board a boat for top speed', () => {
    const eng = new GameEngine({ seed: 303, includeBots: false })
    eng.world.setTile(0, 64, 64, TileId.GRASS)
    eng.world.setTile(0, 65, 64, TileId.WATER)
    eng.world.setTile(0, 66, 64, TileId.DEEP_WATER)
    eng.world.setTile(0, 67, 64, TileId.DEEP_WATER)
    eng.player.x = 64 * 16 + 8
    eng.player.y = 64 * 16 + 8
    eng.player.dir = 'right'
    expect(eng.player.swimming).toBe(false)

    // Walk directly into WATER without a boat -> swims!
    for (let i = 0; i < 12; i++) eng.moveActor(eng.player, 1, 0, 0.05, false)
    expect(eng.player.x).toBeGreaterThan(65 * 16)
    expect(eng.player.swimming).toBe(true)
    expect(eng.player.inBoat).toBe(false)

    // Swim into DEEP_WATER and verify sprint-swimming covers more distance than relaxed swimming
    const xRelaxedStart = eng.player.x
    eng.moveActor(eng.player, 1, 0, 0.1, false)
    const relaxedDelta = eng.player.x - xRelaxedStart
    const xSprintStart = eng.player.x
    eng.moveActor(eng.player, 1, 0, 0.1, true)
    const sprintDelta = eng.player.x - xSprintStart
    expect(sprintDelta).toBeGreaterThan(relaxedDelta * 1.2)

    // Boarding a Boat while swimming switches out of swimming and sails even faster!
    addItemToInventory(eng.player.inventory, 'boat_item', 1)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'boat_item')
    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.player.inBoat).toBe(true)
    expect(eng.player.swimming).toBe(false)
    const beforeBoatX = eng.player.x
    eng.moveActor(eng.player, 1, 0, 0.2)
    expect(eng.player.x).toBeGreaterThan(beforeBoatX + 12)
  })

  test('Hoe tills farmland, Wheat plants & grows, Obsidian Heart permanently raises max HP', () => {
    const eng = new GameEngine({ seed: 404, includeBots: false })
    eng.world.setTile(0, 65, 65, TileId.GRASS)
    addItemToInventory(eng.player.inventory, 'wood_hoe', 1)
    addItemToInventory(eng.player.inventory, 'wheat', 2)
    addItemToInventory(eng.player.inventory, 'obsidian_heart', 1)

    eng.player.x = 64 * 16 + 8
    eng.player.y = 65 * 16 + 8
    eng.player.dir = 'right'
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'wood_hoe')
    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.world.getTile(0, 65, 65)).toBe(TileId.FARMLAND)

    eng.player.attackCooldown = 0
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'wheat')
    expect(eng.performPrimaryAction(eng.player)).toBe(true)
    expect(eng.world.getTile(0, 65, 65)).toBe(TileId.WHEAT_1)

    const maxHpBefore = eng.player.maxHp
    expect(eng.consumeItem(eng.player, 'obsidian_heart')).toBe(true)
    expect(eng.player.maxHp).toBe(maxHpBefore + 2)
  })
})
