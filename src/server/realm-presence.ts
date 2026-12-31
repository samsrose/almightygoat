// Live player counts for the public realms, kept in memory by the world rooms.

import type { SharedMode } from '../net/room-protocol'

export class RealmPresence {
  private readonly counts = new Map<string, number>()

  private key(mode: SharedMode, worldId: string): string {
    return `${mode}:${worldId}`
  }

  set(mode: SharedMode, worldId: string, players: number): void {
    const key = this.key(mode, worldId)
    if (players <= 0) this.counts.delete(key)
    else this.counts.set(key, players)
  }

  count(mode: SharedMode, worldId: string): number {
    return this.counts.get(this.key(mode, worldId)) ?? 0
  }
}
