import { useEffect, useRef, useState } from 'react'
import { Pencil, Tag, Users } from 'lucide-react'
import type { PlayerProfile, WorldSummary } from '../game/profile'
import { PUBLIC_REALMS } from '../game/realms'
import { formatPlaneLabel, type PlaneId } from '../game/types'
import { RealmList } from './RealmList'
import { FbButton } from './primitives'
import { TitleBackdrop } from './TitleBackdrop'

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

function describeWorld(w: WorldSummary | undefined): string | null {
  if (!w) return null
  const parts = [`Day ${w.day + 1}`, `Score ${w.score.toLocaleString()}`, formatPlaneLabel(w.plane as PlaneId)]
  return parts.join(' · ')
}

function savedPublicRealm(profile: PlayerProfile): { name: string; progress: string } | null {
  for (const realm of PUBLIC_REALMS) {
    const progress = describeWorld(profile.worlds[`survival.${realm.id}`])
    if (progress) return { name: realm.name, progress }
  }
  return null
}

export function TitleOverlay(props: {
  /** The name the player chose (as typed), not the lowercased handle. */
  playerName: string
  /** Signed in on Discord: the name comes from the Discord account and is not edited here. */
  nameFromDiscord: boolean
  /** Discord avatar URL, when signed in on Discord. */
  avatarUrl?: string | null
  /** Starts the Discord website sign-in and server install; absent inside Discord or when signed in. */
  discordLoginUrl?: string
  profile: PlayerProfile
  loadingSlot: string | null
  initialRoom?: string
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onPlayPublic: (worldId: string) => void
  onPlayPrivate: (code: string) => void
  onChangeName: (name: string) => void
  onRequestFullscreen: () => void
}) {
  const [joinCode, setJoinCode] = useState(
    props.initialRoom?.startsWith('room-') ? props.initialRoom.slice(5) : '',
  )
  // The voice channel's room code can arrive after first paint, when Discord sign-in finishes.
  const joinTouched = useRef(props.initialRoom !== undefined)
  useEffect(() => {
    const code = props.initialRoom?.startsWith('room-') ? props.initialRoom.slice(5) : ''
    if (code && !joinTouched.current) setJoinCode(code)
  }, [props.initialRoom])
  // Discord names are fixed: the field always shows the account name.
  const nameLocked = props.nameFromDiscord
  const [editingName, setEditingName] = useState(props.playerName)
  const nameFocused = useRef(false)
  useEffect(() => {
    if (!nameFocused.current || nameLocked) setEditingName(props.playerName)
  }, [props.playerName, nameLocked])

  /** Keeps a typed name even when the field never lost focus before a world was picked. */
  const commitName = () => {
    const name = editingName.trim()
    if (nameLocked || !name || name === props.playerName) return
    props.onChangeName(editingName)
  }

  const handlePlayPublic = (worldId: string) => {
    commitName()
    props.onPlayPublic(worldId)
  }

  const handleJoinPrivate = () => {
    commitName()
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    const code = clean.length >= 4 ? clean : randomRoomCode()
    props.onPlayPrivate(code)
  }

  const hasCode = joinCode.trim().length >= 4
  const busy = props.loadingSlot !== null
  const savedRealm = savedPublicRealm(props.profile)

  return (
    <div className="mb-title-screen">
      <TitleBackdrop />
      <header className="mb-lockup">
        <h1 className="mb-logo" aria-label="Adventures of the Almighty">
          <span className="mb-logo-edge" aria-hidden="true">
            Adventures of the
            <br />
            Almighty
          </span>
          <span className="mb-logo-fill" aria-hidden="true">
            Adventures of the
            <br />
            Almighty
          </span>
        </h1>
      </header>

      <div className="mb-home-grid">
        <div className="fb-dialog mb-home-card">
          <p className="mb-blurb">
            Welcome to the Goat World. Pick a public realm on the right, or make a private room
            and send the code to friends to play together.
          </p>
          <div className="fb-divider" />

          {savedRealm && (
            <div className="mb-world-line">
              <span aria-hidden="true">✦</span>
              <span>
                {savedRealm.name} · {savedRealm.progress}
              </span>
              <span aria-hidden="true">✦</span>
            </div>
          )}
          <div className="mb-room-row">
            <label className="mb-room-code">
              <Tag size={14} aria-hidden="true" />
              <input
                className="fb-input lg fb-mono"
                placeholder="Room code"
                aria-label="Room code"
                maxLength={6}
                value={joinCode}
                onChange={(e) => {
                  joinTouched.current = true
                  setJoinCode(e.target.value.toUpperCase())
                }}
              />
            </label>
            <FbButton variant="secondary" size="lg" style={{ flex: 1, minWidth: 0 }} onClick={handleJoinPrivate} disabled={busy}>
              <Users size={15} />
              <span>{hasCode ? `Join ${joinCode.trim()}` : 'Join Private Room'}</span>
            </FbButton>
          </div>

          <div className="mb-name-row">
            <span className="mb-name-label">
              {props.avatarUrl && (
                <img
                  src={props.avatarUrl}
                  alt=""
                  width={24}
                  height={24}
                  style={{ borderRadius: '50%', display: 'block' }}
                />
              )}
              Your name
              {props.nameFromDiscord && <span className="mb-you-tag">Discord</span>}
            </span>
            <label className="mb-name-field">
              <input
                readOnly={nameLocked}
                title={props.nameFromDiscord ? 'Your Discord name' : undefined}
                className="fb-input sm"
                value={nameLocked ? props.playerName : editingName}
                aria-label="Your name"
                maxLength={18}
                onChange={(e) => setEditingName(e.target.value)}
                onFocus={() => {
                  nameFocused.current = true
                }}
                onBlur={() => {
                  nameFocused.current = false
                  if (editingName.trim() && editingName.trim() !== props.playerName) {
                    props.onChangeName(editingName)
                  } else {
                    setEditingName(props.playerName)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
              {!nameLocked && <Pencil size={13} aria-hidden="true" />}
            </label>
          </div>
          {props.discordLoginUrl && !nameLocked && (
            <a className="mb-link-button" href={props.discordLoginUrl}>
              Sign in with Discord
            </a>
          )}
        </div>

        <div className="fb-dialog mb-home-card">
          <RealmList busy={busy} onJoin={handlePlayPublic} />
        </div>
      </div>
      <nav className="mb-legal-links" aria-label="Legal">
        <a href="/tos">Terms of Service</a>
        <a href="/pp">Privacy Policy</a>
      </nav>
    </div>
  )
}
