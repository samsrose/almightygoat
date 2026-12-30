import { getItemDef } from './items'
import type { InventoryItem, StationType } from './types'

export interface CraftingRecipe {
  id: string
  station: StationType
  outputId: string
  outputCount: number
  ingredients: Array<{ id: string; count: number }>
  scoreReward: number
}

export const RECIPES: CraftingRecipe[] = [
  // HAND (Personal quick crafting)
  { id: 'hand_workbench', station: 'hand', outputId: 'workbench', outputCount: 1, ingredients: [{ id: 'wood', count: 9 }], scoreReward: 25 },
  { id: 'hand_wood_floor', station: 'hand', outputId: 'wood_floor_item', outputCount: 4, ingredients: [{ id: 'wood', count: 3 }], scoreReward: 8 },
  { id: 'hand_torch', station: 'hand', outputId: 'torch', outputCount: 3, ingredients: [{ id: 'wood', count: 2 }, { id: 'coal', count: 2 }], scoreReward: 10 },
  { id: 'hand_wood_pick', station: 'hand', outputId: 'wood_pickaxe', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 15 },
  { id: 'hand_wood_axe', station: 'hand', outputId: 'wood_axe', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 15 },
  { id: 'hand_ladder', station: 'hand', outputId: 'ladder_item', outputCount: 1, ingredients: [{ id: 'wood', count: 8 }], scoreReward: 20 },

  // WORKBENCH (Core tools, stations, vertical building!)
  { id: 'wb_furnace', station: 'workbench', outputId: 'furnace', outputCount: 1, ingredients: [{ id: 'stone', count: 15 }], scoreReward: 35 },
  { id: 'wb_oven', station: 'workbench', outputId: 'oven', outputCount: 1, ingredients: [{ id: 'stone', count: 12 }, { id: 'coal', count: 3 }], scoreReward: 35 },
  { id: 'wb_anvil', station: 'workbench', outputId: 'anvil', outputCount: 1, ingredients: [{ id: 'iron_bar', count: 8 }], scoreReward: 60 },
  { id: 'wb_loom', station: 'workbench', outputId: 'loom', outputCount: 1, ingredients: [{ id: 'wood', count: 12 }, { id: 'string', count: 3 }], scoreReward: 35 },
  { id: 'wb_enchanter', station: 'workbench', outputId: 'enchanter', outputCount: 1, ingredients: [{ id: 'stone', count: 9 }, { id: 'lapis', count: 5 }, { id: 'gold_bar', count: 3 }], scoreReward: 80 },
  { id: 'wb_chest', station: 'workbench', outputId: 'chest', outputCount: 1, ingredients: [{ id: 'wood', count: 12 }], scoreReward: 25 },
  { id: 'wb_lantern', station: 'workbench', outputId: 'lantern', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }, { id: 'iron_bar', count: 2 }, { id: 'slime', count: 2 }], scoreReward: 40 },
  { id: 'wb_lantern_coal', station: 'workbench', outputId: 'lantern', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }, { id: 'coal', count: 5 }], scoreReward: 35 },
  { id: 'wb_bed', station: 'workbench', outputId: 'bed', outputCount: 1, ingredients: [{ id: 'wood', count: 9 }, { id: 'cloth', count: 5 }], scoreReward: 40 },
  { id: 'wb_boat', station: 'workbench', outputId: 'boat_item', outputCount: 1, ingredients: [{ id: 'wood', count: 12 }], scoreReward: 35 },
  { id: 'wb_ladder', station: 'workbench', outputId: 'ladder_item', outputCount: 2, ingredients: [{ id: 'wood', count: 9 }], scoreReward: 30 },
  { id: 'wb_railing', station: 'workbench', outputId: 'railing_item', outputCount: 4, ingredients: [{ id: 'wood', count: 5 }], scoreReward: 15 },
  { id: 'wb_bridge', station: 'workbench', outputId: 'bridge_item', outputCount: 4, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 15 },
  { id: 'wb_wood_wall', station: 'workbench', outputId: 'wood_wall_item', outputCount: 4, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 12 },
  { id: 'wb_stone_floor', station: 'workbench', outputId: 'stone_floor_item', outputCount: 4, ingredients: [{ id: 'stone', count: 6 }], scoreReward: 14 },
  { id: 'wb_stone_wall', station: 'workbench', outputId: 'stone_wall_item', outputCount: 4, ingredients: [{ id: 'stone', count: 8 }], scoreReward: 16 },
  { id: 'wb_obsidian_floor', station: 'workbench', outputId: 'obsidian_floor_item', outputCount: 4, ingredients: [{ id: 'obsidian_shard', count: 6 }], scoreReward: 40 },
  { id: 'wb_obsidian_wall', station: 'workbench', outputId: 'obsidian_wall_item', outputCount: 4, ingredients: [{ id: 'obsidian_shard', count: 8 }], scoreReward: 45 },
  { id: 'wb_door', station: 'workbench', outputId: 'door_item', outputCount: 2, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 15 },
  { id: 'wb_wood_sword', station: 'workbench', outputId: 'wood_sword', outputCount: 1, ingredients: [{ id: 'wood', count: 8 }], scoreReward: 18 },
  { id: 'wb_wood_shovel', station: 'workbench', outputId: 'wood_shovel', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 14 },
  { id: 'wb_wood_hoe', station: 'workbench', outputId: 'wood_hoe', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }], scoreReward: 14 },
  { id: 'wb_wood_bow', station: 'workbench', outputId: 'wood_bow', outputCount: 1, ingredients: [{ id: 'wood', count: 8 }, { id: 'string', count: 3 }], scoreReward: 25 },
  { id: 'wb_arrows', station: 'workbench', outputId: 'arrow', outputCount: 10, ingredients: [{ id: 'wood', count: 3 }, { id: 'stone', count: 2 }], scoreReward: 12 },
  { id: 'wb_rock_sword', station: 'workbench', outputId: 'rock_sword', outputCount: 1, ingredients: [{ id: 'wood', count: 5 }, { id: 'stone', count: 8 }], scoreReward: 25 },
  { id: 'wb_rock_pick', station: 'workbench', outputId: 'rock_pickaxe', outputCount: 1, ingredients: [{ id: 'wood', count: 5 }, { id: 'stone', count: 8 }], scoreReward: 25 },
  { id: 'wb_rock_axe', station: 'workbench', outputId: 'rock_axe', outputCount: 1, ingredients: [{ id: 'wood', count: 5 }, { id: 'stone', count: 8 }], scoreReward: 25 },
  { id: 'wb_rock_shovel', station: 'workbench', outputId: 'rock_shovel', outputCount: 1, ingredients: [{ id: 'wood', count: 5 }, { id: 'stone', count: 6 }], scoreReward: 20 },
  { id: 'wb_rock_hoe', station: 'workbench', outputId: 'rock_hoe', outputCount: 1, ingredients: [{ id: 'wood', count: 5 }, { id: 'stone', count: 6 }], scoreReward: 20 },
  { id: 'wb_fishing_rod', station: 'workbench', outputId: 'fishing_rod', outputCount: 1, ingredients: [{ id: 'wood', count: 6 }, { id: 'string', count: 3 }], scoreReward: 25 },
  { id: 'wb_grapple_ladder', station: 'workbench', outputId: 'grapple_ladder', outputCount: 1, ingredients: [{ id: 'wood', count: 9 }, { id: 'iron_bar', count: 5 }], scoreReward: 55 },

  // FURNACE (Smelting bars)
  { id: 'fn_iron_bar', station: 'furnace', outputId: 'iron_bar', outputCount: 2, ingredients: [{ id: 'iron_ore', count: 3 }, { id: 'coal', count: 2 }], scoreReward: 25 },
  { id: 'fn_gold_bar', station: 'furnace', outputId: 'gold_bar', outputCount: 2, ingredients: [{ id: 'gold_ore', count: 3 }, { id: 'coal', count: 2 }], scoreReward: 40 },
  { id: 'fn_mythril_bar', station: 'furnace', outputId: 'mythril_bar', outputCount: 2, ingredients: [{ id: 'obsidian_shard', count: 3 }, { id: 'gem', count: 2 }, { id: 'coal', count: 3 }], scoreReward: 85 },
  { id: 'fn_starsteel_bar', station: 'furnace', outputId: 'starsteel_bar', outputCount: 2, ingredients: [{ id: 'mythril_bar', count: 3 }, { id: 'thunder_crystal', count: 2 }, { id: 'coal', count: 3 }], scoreReward: 120 },

  // OVEN (Cooking)
  { id: 'ov_bread', station: 'oven', outputId: 'bread', outputCount: 2, ingredients: [{ id: 'wheat', count: 5 }], scoreReward: 20 },
  { id: 'ov_apple_pie', station: 'oven', outputId: 'apple_pie', outputCount: 1, ingredients: [{ id: 'wheat', count: 3 }, { id: 'apple', count: 3 }], scoreReward: 35 },
  { id: 'ov_cooked_meat', station: 'oven', outputId: 'cooked_meat', outputCount: 2, ingredients: [{ id: 'raw_meat', count: 3 }, { id: 'coal', count: 2 }], scoreReward: 28 },

  // ANVIL (High-tier tools & armor)
  { id: 'an_iron_sword', station: 'anvil', outputId: 'iron_sword', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'iron_bar', count: 6 }], scoreReward: 45 },
  { id: 'an_iron_pick', station: 'anvil', outputId: 'iron_pickaxe', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'iron_bar', count: 6 }], scoreReward: 45 },
  { id: 'an_iron_axe', station: 'anvil', outputId: 'iron_axe', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'iron_bar', count: 6 }], scoreReward: 45 },
  { id: 'an_iron_bow', station: 'anvil', outputId: 'iron_bow', outputCount: 1, ingredients: [{ id: 'iron_bar', count: 5 }, { id: 'string', count: 3 }], scoreReward: 50 },
  { id: 'an_iron_armor', station: 'anvil', outputId: 'iron_armor', outputCount: 1, ingredients: [{ id: 'iron_bar', count: 9 }], scoreReward: 60 },

  { id: 'an_gold_sword', station: 'anvil', outputId: 'gold_sword', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'gold_bar', count: 6 }], scoreReward: 65 },
  { id: 'an_gold_pick', station: 'anvil', outputId: 'gold_pickaxe', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'gold_bar', count: 6 }], scoreReward: 65 },
  { id: 'an_gold_armor', station: 'anvil', outputId: 'gold_armor', outputCount: 1, ingredients: [{ id: 'gold_bar', count: 9 }], scoreReward: 80 },

  { id: 'an_gem_sword', station: 'anvil', outputId: 'gem_sword', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'gem', count: 6 }], scoreReward: 100 },
  { id: 'an_gem_pick', station: 'anvil', outputId: 'gem_pickaxe', outputCount: 1, ingredients: [{ id: 'wood', count: 3 }, { id: 'gem', count: 6 }], scoreReward: 100 },
  { id: 'an_gem_bow', station: 'anvil', outputId: 'gem_bow', outputCount: 1, ingredients: [{ id: 'gem', count: 6 }, { id: 'string', count: 3 }], scoreReward: 100 },
  { id: 'an_gem_armor', station: 'anvil', outputId: 'gem_armor', outputCount: 1, ingredients: [{ id: 'gem', count: 9 }], scoreReward: 120 },

  { id: 'an_obsidian_sword', station: 'anvil', outputId: 'obsidian_sword', outputCount: 1, ingredients: [{ id: 'iron_bar', count: 3 }, { id: 'obsidian_shard', count: 8 }], scoreReward: 150 },
  { id: 'an_obsidian_pick', station: 'anvil', outputId: 'obsidian_pickaxe', outputCount: 1, ingredients: [{ id: 'iron_bar', count: 3 }, { id: 'obsidian_shard', count: 8 }], scoreReward: 150 },
  { id: 'an_obsidian_armor', station: 'anvil', outputId: 'obsidian_armor', outputCount: 1, ingredients: [{ id: 'obsidian_shard', count: 11 }], scoreReward: 180 },

  { id: 'an_starsteel_sword', station: 'anvil', outputId: 'starsteel_sword', outputCount: 1, ingredients: [{ id: 'starsteel_bar', count: 8 }, { id: 'thunder_crystal', count: 3 }], scoreReward: 250 },
  { id: 'an_starsteel_pick', station: 'anvil', outputId: 'starsteel_pickaxe', outputCount: 1, ingredients: [{ id: 'starsteel_bar', count: 8 }, { id: 'thunder_crystal', count: 3 }], scoreReward: 250 },

  // LOOM (Weaving & light armor)
  { id: 'lm_cloth', station: 'loom', outputId: 'cloth', outputCount: 2, ingredients: [{ id: 'string', count: 5 }], scoreReward: 15 },
  { id: 'lm_string', station: 'loom', outputId: 'string', outputCount: 3, ingredients: [{ id: 'wheat', count: 3 }], scoreReward: 12 },
  { id: 'lm_leather_armor', station: 'loom', outputId: 'leather_armor', outputCount: 1, ingredients: [{ id: 'leather', count: 8 }], scoreReward: 35 },
  { id: 'lm_snake_armor', station: 'loom', outputId: 'snake_armor', outputCount: 1, ingredients: [{ id: 'snake_scale', count: 8 }], scoreReward: 55 },

  // ENCHANTER / ALCHEMY BENCH (Potions, Turrets, Boss Totems)
  { id: 'en_health', station: 'enchanter', outputId: 'potion_health', outputCount: 2, ingredients: [{ id: 'apple', count: 3 }, { id: 'lapis', count: 2 }], scoreReward: 35 },
  { id: 'en_speed', station: 'enchanter', outputId: 'potion_speed', outputCount: 2, ingredients: [{ id: 'slime', count: 3 }, { id: 'lapis', count: 2 }], scoreReward: 35 },
  { id: 'en_light', station: 'enchanter', outputId: 'potion_light', outputCount: 2, ingredients: [{ id: 'coal', count: 3 }, { id: 'lapis', count: 2 }], scoreReward: 35 },
  { id: 'en_lava', station: 'enchanter', outputId: 'potion_lava', outputCount: 2, ingredients: [{ id: 'slime', count: 3 }, { id: 'gold_bar', count: 2 }], scoreReward: 45 },
  { id: 'en_strength', station: 'enchanter', outputId: 'potion_strength', outputCount: 2, ingredients: [{ id: 'bone', count: 3 }, { id: 'gem', count: 2 }], scoreReward: 55 },
  { id: 'en_turret', station: 'enchanter', outputId: 'turret', outputCount: 1, ingredients: [{ id: 'stone', count: 9 }, { id: 'lapis', count: 3 }, { id: 'iron_bar', count: 3 }], scoreReward: 70 },
  { id: 'en_air_totem', station: 'enchanter', outputId: 'air_totem', outputCount: 1, ingredients: [{ id: 'thunder_crystal', count: 3 }, { id: 'gold_bar', count: 5 }], scoreReward: 100 },
]

export function countItem(inventory: InventoryItem[], id: string): number {
  let total = 0
  for (const item of inventory) {
    if (item.id === id) total += item.count
  }
  return total
}

export function addItemToInventory(
  inventory: InventoryItem[],
  id: string,
  count: number,
): void {
  if (count <= 0) return
  const def = getItemDef(id)
  if (def.stackable) {
    const existing = inventory.find((it) => it.id === id)
    if (existing) {
      existing.count += count
      return
    }
    inventory.push({ id, count })
    return
  }
  for (let i = 0; i < count; i++) {
    inventory.push({
      id,
      count: 1,
      durability: def.maxDurability,
      maxDurability: def.maxDurability,
    })
  }
}

export function removeItemFromInventory(
  inventory: InventoryItem[],
  id: string,
  count: number,
): boolean {
  if (countItem(inventory, id) < count) return false
  let remaining = count
  for (let i = inventory.length - 1; i >= 0 && remaining > 0; i--) {
    if (inventory[i].id !== id) continue
    if (inventory[i].count <= remaining) {
      remaining -= inventory[i].count
      inventory.splice(i, 1)
    } else {
      inventory[i].count -= remaining
      remaining = 0
    }
  }
  return true
}

export function canCraft(
  inventory: InventoryItem[],
  recipe: CraftingRecipe,
  creative = false,
): boolean {
  if (creative) return true
  return recipe.ingredients.every(
    (ing) => countItem(inventory, ing.id) >= ing.count,
  )
}

export function craftRecipe(
  inventory: InventoryItem[],
  recipe: CraftingRecipe,
  creative = false,
): boolean {
  if (!canCraft(inventory, recipe, creative)) return false
  if (!creative) {
    for (const ing of recipe.ingredients) {
      removeItemFromInventory(inventory, ing.id, ing.count)
    }
  }
  addItemToInventory(inventory, recipe.outputId, recipe.outputCount)
  return true
}

export function getRecipesForStation(station: StationType): CraftingRecipe[] {
  if (station === 'workbench') {
    return RECIPES.filter((r) => r.station === 'workbench' || r.station === 'hand')
  }
  return RECIPES.filter((r) => r.station === station)
}
