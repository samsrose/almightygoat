import {
  TileId,
  type ArmorTier,
  type FurnitureType,
  type ItemCategory,
  type ToolKind,
  type ToolTier,
} from './types'

export interface ItemDef {
  id: string
  name: string
  category: ItemCategory
  stackable: boolean
  description: string
  toolKind?: ToolKind
  toolTier?: ToolTier
  tierLevel?: number
  damage?: number
  minePower?: number
  staminaCost?: number
  maxDurability?: number
  armorTier?: ArmorTier
  armorDefense?: number
  armorColor?: string
  foodHeal?: number
  foodHunger?: number
  placesTile?: TileId
  placesFurniture?: FurnitureType
  potionKind?: 'health' | 'speed' | 'light' | 'lava' | 'strength'
  lightRadius?: number
}

export const TIER_ORDER: Record<ToolTier, number> = {
  wood: 1,
  rock: 2,
  iron: 3,
  gold: 4,
  gem: 5,
  obsidian: 6,
  starsteel: 7,
}

const TIER_STATS: Record<
  ToolTier,
  { label: string; dmg: number; mine: number; dur: number; stam: number }
> = {
  wood: { label: 'Wood', dmg: 3, mine: 2, dur: 45, stam: 1 },
  rock: { label: 'Rock', dmg: 4, mine: 3, dur: 75, stam: 1 },
  iron: { label: 'Iron', dmg: 6, mine: 5, dur: 120, stam: 1 },
  gold: { label: 'Gold', dmg: 8, mine: 6, dur: 110, stam: 1 },
  gem: { label: 'Almighty', dmg: 11, mine: 9, dur: 190, stam: 1 },
  obsidian: { label: 'Obsidian', dmg: 14, mine: 12, dur: 280, stam: 1 },
  starsteel: { label: 'Starsteel', dmg: 19, mine: 16, dur: 420, stam: 1 },
}

const TOOL_ITEMS: ItemDef[] = []
for (const tier of Object.keys(TIER_STATS) as ToolTier[]) {
  const s = TIER_STATS[tier]
  const lvl = TIER_ORDER[tier]
  TOOL_ITEMS.push(
    {
      id: `${tier}_sword`,
      name: `${s.label} Sword`,
      category: 'tool',
      stackable: false,
      description: `Crisp melee blade (${s.dmg + 2} dmg).`,
      toolKind: 'sword',
      toolTier: tier,
      tierLevel: lvl,
      damage: s.dmg + 2,
      minePower: 1,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
    {
      id: `${tier}_pickaxe`,
      name: `${s.label} Pickaxe`,
      category: 'tool',
      stackable: false,
      description: `Mines rock & tier-${lvl} ores (${s.mine} pwr).`,
      toolKind: 'pickaxe',
      toolTier: tier,
      tierLevel: lvl,
      damage: Math.max(2, s.dmg - 1),
      minePower: s.mine,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
    {
      id: `${tier}_axe`,
      name: `${s.label} Axe`,
      category: 'tool',
      stackable: false,
      description: `Chops trees & timber swiftly (${s.mine} pwr).`,
      toolKind: 'axe',
      toolTier: tier,
      tierLevel: lvl,
      damage: s.dmg,
      minePower: s.mine,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
    {
      id: `${tier}_shovel`,
      name: `${s.label} Shovel`,
      category: 'tool',
      stackable: false,
      description: `Digs dirt, sand, and paths.`,
      toolKind: 'shovel',
      toolTier: tier,
      tierLevel: lvl,
      damage: 2,
      minePower: s.mine,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
    {
      id: `${tier}_hoe`,
      name: `${s.label} Hoe`,
      category: 'tool',
      stackable: false,
      description: `Tills grass/dirt into farmland.`,
      toolKind: 'hoe',
      toolTier: tier,
      tierLevel: lvl,
      damage: 2,
      minePower: 2,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
    {
      id: `${tier}_bow`,
      name: `${s.label} Bow`,
      category: 'tool',
      stackable: false,
      description: `Fires arrows — even downward from elevated decks!`,
      toolKind: 'bow',
      toolTier: tier,
      tierLevel: lvl,
      damage: s.dmg + 1,
      minePower: 1,
      staminaCost: s.stam,
      maxDurability: s.dur,
    },
  )
}

const SPECIAL_ITEMS: ItemDef[] = [
  {
    id: 'power_glove',
    name: 'Power Glove',
    category: 'tool',
    stackable: false,
    description: 'Pick up & move placed Workbenches, Furnaces, Chests & Lanterns!',
    toolKind: 'glove',
    tierLevel: 1,
    damage: 2,
    staminaCost: 0,
  },
  {
    id: 'fishing_rod',
    name: 'Fishing Rod',
    category: 'tool',
    stackable: false,
    description: 'Cast into water to catch fresh fish for cooking.',
    toolKind: 'fishing_rod',
    tierLevel: 2,
    damage: 1,
    staminaCost: 1,
    maxDurability: 60,
  },
  {
    id: 'grapple_ladder',
    name: 'Grappling Ladder',
    category: 'tool',
    stackable: false,
    description: 'Instantly deploys a climbable ladder up to the plane above.',
    toolKind: 'grapple_ladder',
    tierLevel: 4,
    damage: 2,
    staminaCost: 1,
    maxDurability: 35,
  },
  // Resources
  { id: 'wood', name: 'Wood', category: 'resource', stackable: true, description: 'Chopped oak and pine logs.' },
  { id: 'stone', name: 'Stone', category: 'resource', stackable: true, description: 'Mined gray rock chunks.' },
  { id: 'coal', name: 'Coal', category: 'resource', stackable: true, description: 'Fuel for smelting ore and crafting torches.' },
  { id: 'iron_ore', name: 'Iron Ore', category: 'resource', stackable: true, description: 'Smelt in a Furnace into Iron Bars.' },
  { id: 'iron_bar', name: 'Iron Bar', category: 'resource', stackable: true, description: 'Forged iron ingot for sturdy gear.' },
  { id: 'gold_ore', name: 'Gold Ore', category: 'resource', stackable: true, description: 'Mined in Cave -2.' },
  { id: 'gold_bar', name: 'Gold Bar', category: 'resource', stackable: true, description: 'Gleaming gold ingot.' },
  { id: 'lapis', name: 'Lapis', category: 'resource', stackable: true, description: 'Mystic blue stone for potions & enchanting.' },
  { id: 'gem', name: 'Almighty', category: 'resource', stackable: true, description: 'Rare purple crystal from Depths -3.' },
  { id: 'obsidian_shard', name: 'Obsidian Shard', category: 'resource', stackable: true, description: 'Forged from Dungeon -4 obsidian veins.' },
  { id: 'mythril_bar', name: 'Mythril Bar', category: 'resource', stackable: true, description: 'Endgame abyssal metal.' },
  { id: 'starsteel_bar', name: 'Starsteel Bar', category: 'resource', stackable: true, description: 'Supreme radiant alloy from Abyss -5.' },
  { id: 'thunder_crystal', name: 'Thunder Crystal', category: 'resource', stackable: true, description: 'Storm crystal from Sky Citadel +3.' },
  { id: 'string', name: 'String', category: 'resource', stackable: true, description: 'Spun thread for bows and fishing rods.' },
  { id: 'cloth', name: 'Cloth', category: 'resource', stackable: true, description: 'Woven wool cloth for beds and sails.' },
  { id: 'leather', name: 'Leather', category: 'resource', stackable: true, description: 'Cured hide from cows.' },
  { id: 'snake_scale', name: 'Snake Scale', category: 'resource', stackable: true, description: 'Tough emerald scales from cave snakes.' },
  { id: 'slime', name: 'Slime Gel', category: 'resource', stackable: true, description: 'Bouncy gel for potions and torches.' },
  { id: 'bone', name: 'Bone', category: 'resource', stackable: true, description: 'Dropped by skeletons.' },
  { id: 'arrow', name: 'Arrows', category: 'resource', stackable: true, description: 'Ammunition for any bow.' },
  { id: 'obsidian_heart', name: 'Obsidian Heart', category: 'potion', stackable: true, description: 'Consume to permanently raise Max HP by +2!' },
  { id: 'air_totem', name: 'Totem of Air', category: 'resource', stackable: true, description: 'Use on Sky +2/+3 to summon the Air Wizard!' },

  // Food & Farming
  { id: 'wheat', name: 'Wheat Seeds', category: 'food', stackable: true, description: 'Plant on farmland or bake into Bread.', foodHeal: 1, foodHunger: 1 },
  { id: 'apple', name: 'Apple', category: 'food', stackable: true, description: 'Crisp orchard apple (+2 HP, +3 Food).', foodHeal: 2, foodHunger: 3 },
  { id: 'bread', name: 'Bread', category: 'food', stackable: true, description: 'Warm baked loaf (+4 HP, +6 Food).', foodHeal: 4, foodHunger: 6 },
  { id: 'apple_pie', name: 'Apple Pie', category: 'food', stackable: true, description: 'Oven delicacy (+8 HP, +10 Food).', foodHeal: 8, foodHunger: 10 },
  { id: 'raw_meat', name: 'Raw Meat', category: 'food', stackable: true, description: 'Cook in an Oven for rich nourishment.', foodHeal: 1, foodHunger: 2 },
  { id: 'cooked_meat', name: 'Roast Steak', category: 'food', stackable: true, description: 'Hearty meal (+6 HP, +8 Food).', foodHeal: 6, foodHunger: 8 },
  { id: 'fish', name: 'Fresh Fish', category: 'food', stackable: true, description: 'Caught from lakes (+3 HP, +5 Food).', foodHeal: 3, foodHunger: 5 },

  // Armor
  { id: 'leather_armor', name: 'Leather Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 18%.', armorTier: 'leather', armorDefense: 0.18, armorColor: '#945d36' },
  { id: 'snake_armor', name: 'Snake Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 28%.', armorTier: 'snake', armorDefense: 0.28, armorColor: '#39994e' },
  { id: 'iron_armor', name: 'Iron Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 38%.', armorTier: 'iron', armorDefense: 0.38, armorColor: '#bcc4cf' },
  { id: 'gold_armor', name: 'Gold Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 46%.', armorTier: 'gold', armorDefense: 0.46, armorColor: '#f5cc38' },
  { id: 'gem_armor', name: 'Almighty Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 58%.', armorTier: 'gem', armorDefense: 0.58, armorColor: '#be4af5' },
  { id: 'obsidian_armor', name: 'Obsidian Armor', category: 'armor', stackable: false, description: 'Reduces incoming damage by 70%.', armorTier: 'obsidian', armorDefense: 0.7, armorColor: '#5c338f' },

  // Potions
  { id: 'potion_health', name: 'Health Potion', category: 'potion', stackable: true, description: 'Instantly restores +10 HP!', potionKind: 'health' },
  { id: 'potion_speed', name: 'Speed Potion', category: 'potion', stackable: true, description: '+40% move speed for 45s.', potionKind: 'speed' },
  { id: 'potion_light', name: 'Light Potion', category: 'potion', stackable: true, description: 'Radiant cave vision aura for 90s.', potionKind: 'light' },
  { id: 'potion_lava', name: 'Lava-Resist Potion', category: 'potion', stackable: true, description: 'Walk safely near lava for 60s.', potionKind: 'lava' },
  { id: 'potion_strength', name: 'Strength Potion', category: 'potion', stackable: true, description: '+50% melee & bow damage for 45s.', potionKind: 'strength' },

  // Placeable Tiles & Vertical Structures
  { id: 'wood_floor_item', name: 'Wood Floor', category: 'tile', stackable: true, description: 'Build cabin floors & Plane +1/+2 elevated decks!', placesTile: TileId.WOOD_FLOOR },
  { id: 'stone_floor_item', name: 'Stone Floor', category: 'tile', stackable: true, description: 'Sturdy stone decking — bridges lava too!', placesTile: TileId.STONE_FLOOR },
  { id: 'obsidian_floor_item', name: 'Obsidian Floor', category: 'tile', stackable: true, description: 'Indestructible lava-proof fortress flooring.', placesTile: TileId.OBSIDIAN_FLOOR },
  { id: 'wood_wall_item', name: 'Wood Wall', category: 'tile', stackable: true, description: 'Protective timber wall.', placesTile: TileId.WOOD_WALL },
  { id: 'stone_wall_item', name: 'Stone Wall', category: 'tile', stackable: true, description: 'Fortified rock wall.', placesTile: TileId.STONE_WALL },
  { id: 'obsidian_wall_item', name: 'Obsidian Wall', category: 'tile', stackable: true, description: 'Boss-resistant dungeon wall.', placesTile: TileId.OBSIDIAN_WALL },
  { id: 'railing_item', name: 'Battlement Railing', category: 'tile', stackable: true, description: 'Upper-deck railing: shoot arrows down onto Plane below!', placesTile: TileId.RAILING },
  { id: 'bridge_item', name: 'Wood Bridge', category: 'tile', stackable: true, description: 'Span water rivers and cliff gaps.', placesTile: TileId.BRIDGE },
  { id: 'door_item', name: 'Wood Door', category: 'tile', stackable: true, description: 'Opens and closes with E.', placesTile: TileId.DOOR_CLOSED },
  { id: 'ladder_item', name: 'Sky Ladder', category: 'tile', stackable: true, description: 'Climb between Plane 0 ↔ +1 ↔ +2! Auto-builds landing deck above.', placesTile: TileId.LADDER_UP },
  { id: 'torch', name: 'Torch', category: 'tile', stackable: true, description: 'Place in caves for bright dithered light.', placesTile: TileId.TORCH_TILE, lightRadius: 4.5 },
  { id: 'boat_item', name: 'Wood Boat', category: 'tile', stackable: true, description: 'Use near water to sail smoothly across lakes & oceans!' },

  // Furniture Stations
  { id: 'workbench', name: 'Workbench', category: 'furniture', stackable: true, description: 'Unlocks tools, ladders, floors, boats & stations.', placesFurniture: 'workbench' },
  { id: 'furnace', name: 'Furnace', category: 'furniture', stackable: true, description: 'Smelts Iron, Gold, Obsidian, Mythril & Starsteel bars.', placesFurniture: 'furnace' },
  { id: 'oven', name: 'Oven', category: 'furniture', stackable: true, description: 'Bakes Bread, Apple Pies & Roast Steak.', placesFurniture: 'oven' },
  { id: 'anvil', name: 'Anvil', category: 'furniture', stackable: true, description: 'Forges Iron, Gold, Almighty, Obsidian & Starsteel gear + Armor.', placesFurniture: 'anvil' },
  { id: 'enchanter', name: 'Enchanter Bench', category: 'furniture', stackable: true, description: 'Brews Potions & crafts Turret Totems and Air Totems.', placesFurniture: 'enchanter' },
  { id: 'loom', name: 'Loom', category: 'furniture', stackable: true, description: 'Weaves Cloth, Beds, String & Leather gear.', placesFurniture: 'loom' },
  { id: 'chest', name: 'Chest', category: 'furniture', stackable: true, description: 'Persistent shared or locked item storage.', placesFurniture: 'chest' },
  { id: 'lantern', name: 'Lantern', category: 'furniture', stackable: true, description: 'Powerful radiant light source (radius 6.5) — carry or place!', placesFurniture: 'lantern', lightRadius: 6.5 },
  { id: 'bed', name: 'Bed', category: 'furniture', stackable: true, description: 'Sleep to set respawn point and skip night.', placesFurniture: 'bed' },
  { id: 'turret', name: 'Turret Totem', category: 'furniture', stackable: true, description: 'Automated base-defense crystal shooting nearby hostiles.', placesFurniture: 'turret', lightRadius: 3.5 },
]

export const ITEM_DEFS: Record<string, ItemDef> = Object.fromEntries(
  [...TOOL_ITEMS, ...SPECIAL_ITEMS].map((item) => [item.id, item]),
)

export function getItemDef(id: string): ItemDef {
  return (
    ITEM_DEFS[id] ?? {
      id,
      name: id,
      category: 'resource',
      stackable: true,
      description: '',
    }
  )
}
