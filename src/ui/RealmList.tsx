import { useEffect, useState } from 'react'
import { Play, Users } from 'lucide-react'
import { PUBLIC_REALMS } from '../game/realms'
import { FbButton } from './primitives'

interface RealmRow {
  id: string
  name: string
  players: number
}

const EMPTY_REALMS: RealmRow[] = PUBLIC_REALMS.map((realm) => ({
  id: realm.id,
  name: realm.name,
  players: 0,
}))

function playerLabel(count: number): string {
  return count === 1 ? '1 player' : `${count} players`
}

/** Public realms on the landing screen, with live player counts and a hover Join action. */
export function RealmList(props: {
  busy: boolean
  onJoin: (worldId: string) => void
}) {
  const [realms, setRealms] = useState<RealmRow[]>(EMPTY_REALMS)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = () => {
      void fetch('/api/realms?mode=survival')
        .then((r) => (r.ok ? (r.json() as Promise<{ realms?: RealmRow[] }>) : Promise.reject(new Error(String(r.status)))))
        .then((next) => {
          if (cancelled) return
          const byId = new Map((next.realms ?? []).map((realm) => [realm.id, realm]))
          setRealms(
            PUBLIC_REALMS.map((realm) => ({
              id: realm.id,
              name: realm.name,
              players: byId.get(realm.id)?.players ?? 0,
            })),
          )
          setFailed(false)
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
    }
    load()
    const timer = window.setInterval(load, 3000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  return (
    <section className="mb-realms" aria-label="Public realms">
      <div className="mb-board-head">
        <Users size={16} aria-hidden="true" />
        <span>Public realms</span>
      </div>
      <p className="mb-realms-hint">Choose a realm to join.</p>
      <ul className="mb-realm-list">
        {realms.map((realm) => (
          <li key={realm.id} className="mb-realm-row">
            <span className="mb-realm-name">{realm.name}</span>
            <span className="mb-realm-players fb-mono">{playerLabel(realm.players)}</span>
            <span className="mb-realm-join">
              <FbButton
                variant="primary"
                size="sm"
                disabled={props.busy}
                ariaLabel={`Join ${realm.name}`}
                onClick={() => props.onJoin(realm.id)}
              >
                <Play size={13} fill="currentColor" />
                <span>{props.busy ? 'Loading…' : 'Join'}</span>
              </FbButton>
            </span>
          </li>
        ))}
      </ul>
      {failed && <div className="mb-board-empty">Realm list unavailable right now.</div>}
    </section>
  )
}
