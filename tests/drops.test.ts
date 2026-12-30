import { describe, expect, test } from 'bun:test'
import { getBossDrops } from '../src/game/bosses'
import { GameEngine, MOB_DROPS } from '../src/game/engine'
import { addItemToInventory } from '../src/game/recipes'
import { TileId } from '../src/game/types'
import { getTileMineInfo } from '../src/game/world'

describe('Item drop rates', () => {
  test('natural resource tiles yield smaller stacks than before', () => {
    expect(getTileMineInfo(TileId.TREE_OAK, 0)?.dropCount).toBe(2)
    expect(getTileMineInfo(TileId.TREE_OAK, 0)?.bonusChance).toBe(0.18)
    expect(getTileMineInfo(TileId.TREE_PINE, 0)?.dropCount).toBe(2)
    expect(getTileMineInfo(TileId.ROCK, 0)?.dropCount).toBe(2)
    expect(getTileMineInfo(TileId.COAL_ORE, -1)?.dropCount).toBe(2)
    expect(getTileMineInfo(TileId.IRON_ORE, -1)?.dropCount).toBe(1)
    expect(getTileMineInfo(TileId.GEM_ORE, -3)?.dropCount).toBe(1)
    expect(getTileMineInfo(TileId.WHEAT_3, 0)?.dropCount).toBe(2)
    expect(getTileMineInfo(TileId.WOOD_WALL, 0)?.dropCount).toBe(1)
  })

  test('chopping an oak drops two wood', () => {
    const eng = new GameEngine({ seed: 42, includeBots: false, mode: 'creative' })
    const tx = Math.floor(eng.player.x / 16)
    const ty = Math.floor(eng.player.y / 16) - 1
    eng.world.setTile(0, tx, ty, TileId.TREE_OAK)
    eng.player.dir = 'up'
    addItemToInventory(eng.player.inventory, 'wood_axe', 1)
    eng.player.hotbarIndex = eng.player.inventory.findIndex((i) => i.id === 'wood_axe')

    for (let i = 0; i < 8; i++) {
      eng.player.attackCooldown = 0
      eng.performPrimaryAction(eng.player, { tx, ty })
      if (eng.world.getTile(0, tx, ty) !== TileId.TREE_OAK) break
    }

    expect(eng.world.getTile(0, tx, ty)).not.toBe(TileId.TREE_OAK)
    const wood = eng.drops.find((d) => d.itemId === 'wood')
    expect(wood?.count).toBe(2)
  })

  test('mob loot is chance-based and bosses keep unique rewards', () => {
    for (const drops of Object.values(MOB_DROPS)) {
      for (const drop of drops) {
        expect(drop.chance).toBeGreaterThan(0)
        expect(drop.chance).toBeLessThan(1)
        expect(drop.count).toBeGreaterThan(0)
      }
    }
    expect(getBossDrops('obsidian_knight').some((d) => d.id === 'obsidian_heart' && d.count === 1)).toBe(true)
    expect(getBossDrops('air_wizard').find((d) => d.id === 'gem')?.count).toBe(2)
  })
})
