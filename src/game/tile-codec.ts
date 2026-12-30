// Packs a world's tile edits into a short string: 3 bytes each, as plane index (4 bits), x (7),
// y (7) and tile (6), then base64. Used by saves and by rooms.

import { PLANES, WORLD_SIZE, type TileDiff, type TileId } from './types'
import type { MultiPlaneWorld } from './world'

export function packEdits(world: MultiPlaneWorld): string {
  const bytes: number[] = []
  for (const d of world.exportDiffs()) {
    const planeIndex = PLANES.indexOf(d.plane)
    if (planeIndex < 0) continue
    // An edit that was undone needs no space.
    if (world.generated.planes[d.plane][d.ty * WORLD_SIZE + d.tx] === d.tile) continue
    const packed = (planeIndex << 20) | (d.tx << 13) | (d.ty << 6) | (d.tile & 63)
    bytes.push((packed >> 16) & 255, (packed >> 8) & 255, packed & 255)
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 4096) {
    binary += String.fromCharCode(...bytes.slice(i, i + 4096))
  }
  return btoa(binary)
}

/** Reads packed edits; damaged data yields as many good edits as it holds. */
export function unpackEdits(packed: string): TileDiff[] {
  let binary: string
  try {
    binary = atob(packed)
  } catch {
    return []
  }
  const edits: TileDiff[] = []
  for (let i = 0; i + 2 < binary.length; i += 3) {
    const v = (binary.charCodeAt(i) << 16) | (binary.charCodeAt(i + 1) << 8) | binary.charCodeAt(i + 2)
    const plane = PLANES[(v >> 20) & 15]
    if (plane === undefined) continue
    edits.push({ plane, tx: (v >> 13) & 127, ty: (v >> 6) & 127, tile: (v & 63) as TileId })
  }
  return edits
}
