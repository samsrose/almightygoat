/** The five public realms anyone can join from the landing screen. */

export interface PublicRealm {
  id: string
  name: string
  shortName: string
}

export const PUBLIC_REALMS: readonly PublicRealm[] = [
  { id: 'world-main', name: 'Meadow Realm', shortName: 'Meadow' },
  { id: 'world-crystal', name: 'Crystal Hollow', shortName: 'Crystal' },
  { id: 'world-ember', name: 'Ember Ridge', shortName: 'Ember' },
  { id: 'world-frost', name: 'Frostpeak', shortName: 'Frost' },
  { id: 'world-citadel', name: 'High Citadel', shortName: 'Citadel' },
]

export function publicRealm(id: string): PublicRealm | undefined {
  return PUBLIC_REALMS.find((realm) => realm.id === id)
}

/** Short label for the HUD: a realm name, or a private room code. */
export function sharedWorldLabel(worldId: string): string {
  if (worldId.startsWith('room-')) return worldId.slice(5)
  return publicRealm(worldId)?.shortName ?? worldId
}
