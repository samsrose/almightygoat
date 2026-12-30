// What the engine reports instead of touching sound, screens or the network itself. A solo game
// applies these at once; a room on the server sends them to the browsers they concern.

import type { SfxKind } from '../assets/audio'
import type { BossKind, Direction, PlaneId, StationType } from './types'

/** Something one player should notice. */
export type ActorEvent =
  | { type: 'sound'; sound: SfxKind }
  | { type: 'toast'; text: string }
  | { type: 'popup'; plane: PlaneId; x: number; y: number; text: string; color: string }
  /** Screen shake, plus a short freeze that only a solo game can honour. */
  | { type: 'impact'; shake: number; freeze?: number }
  | { type: 'openStation'; station: StationType }
  | { type: 'openChest'; chestId: string }
  | { type: 'openTrader' }
  | { type: 'questCompleted'; questId: string }
  | { type: 'bossDefeated'; kind: BossKind; name: string }
  | { type: 'scoreRushFinished'; score: number }

/** Something anyone looking at that spot should see. */
export type WorldEffect =
  | { type: 'burst'; plane: PlaneId; x: number; y: number; color: string; count: number }
  | { type: 'popup'; plane: PlaneId; x: number; y: number; text: string; color: string }
  | { type: 'slash'; plane: PlaneId; x: number; y: number; dir: Direction }
  | { type: 'crack'; plane: PlaneId; tx: number; ty: number; damage: number }
