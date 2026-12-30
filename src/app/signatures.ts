// Cheap fingerprints of a world, compared to skip needless re-renders and saves.

import type { GameEngine } from '../game/engine'
import { countItem } from '../game/recipes'

/** Changes whenever something the interface shows changes. */
export function hudSignature(engine: GameEngine, tutorialOpen: boolean): string {
  const p = engine.player
  const q = engine.quests.find((c) => !c.completed)
  const boss = engine.bosses.find((b) => !b.defeated && b.plane === p.plane)
  const night = engine.dayTime01 >= 0.62 && engine.dayTime01 <= 0.92 ? 1 : 0
  const tut = tutorialOpen
    ? [
        countItem(p.inventory, 'wood'),
        countItem(p.inventory, 'wood_floor_item'),
        countItem(p.inventory, 'stone'),
        countItem(p.inventory, 'rock_pickaxe'),
        countItem(p.inventory, 'coal'),
        countItem(p.inventory, 'iron_ore'),
        countItem(p.inventory, 'iron_bar'),
        countItem(p.inventory, 'ladder_item'),
        engine.telemetry.tilesPlaced,
        engine.telemetry.itemsCrafted,
        engine.telemetry.laddersBuilt,
        engine.telemetry.highestPlaneReached,
      ].join(':')
    : ''
  let items = ''
  for (const it of p.inventory) items += `${it.id}:${it.count}:${it.durability ?? ''}|`
  let chests = 0
  for (const f of engine.world.furniture) {
    for (const it of f.chestItems ?? []) chests = (chests * 31 + it.count * 7 + it.id.length) | 0
  }
  return [
    p.hp,
    p.maxHp,
    Math.round(p.stamina * 10),
    Math.floor(p.hunger),
    p.swimming ? 1 : 0,
    p.score,
    p.level,
    p.xp,
    p.plane,
    p.hotbarIndex,
    p.armor ?? '',
    p.carryingFurniture?.type ?? '',
    Math.floor(p.x / 16),
    Math.floor(p.y / 16),
    engine.world.revision,
    engine.chat.length,
    engine.remotePeers.size,
    night,
    q ? `${q.id}:${q.progress}` : 'done',
    boss ? `${boss.id}:${boss.hp}:${boss.phase}` : '',
    engine.mode === 'score_rush' ? Math.floor(engine.scoreRushRemainingSec) : 0,
    items,
    chests,
    engine.world.furniture.length,
    tut,
  ].join('|')
}

/** Changes whenever something a save would capture changes (debounces autosave). */
export function saveSignature(engine: GameEngine): string {
  const p = engine.player
  let inv = 0
  for (let i = 0; i < p.inventory.length; i++) {
    const it = p.inventory[i]
    inv = (inv * 31 + it.count * 7 + (it.durability ?? 0) + it.id.length * 13 + i) | 0
  }
  return [
    engine.world.revision,
    engine.world.furniture.length,
    p.plane,
    Math.floor(p.x / 32),
    Math.floor(p.y / 32),
    p.score,
    p.level,
    p.xp,
    p.armor ?? '',
    p.hotbarIndex,
    inv,
    p.inventory.length,
    engine.quests.reduce((n, q) => n + q.progress + (q.completed ? 100 : 0), 0),
    engine.bosses.filter((b) => b.defeated).length,
    engine.day,
    engine.telemetry.tilesPlaced,
    engine.telemetry.itemsCrafted,
    engine.telemetry.highestPlaneReached,
  ].join('|')
}
