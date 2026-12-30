import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pencil, Pickaxe, Play, Swords, Tag, Trophy, Users } from 'lucide-react'
import type { PlayerProfile, WorldSummary } from '../game/profile'
import { formatPlaneLabel, type GameMode, type PlaneId } from '../game/types'
import { Leaderboards } from './Leaderboards'
import { FbButton, FbSegmented } from './primitives'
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

const MODES: ReadonlyArray<{ id: Exclude<GameMode, 'tutorial'>; label: string; icon: ReactNode }> = [
  { id: 'survival', label: 'Survival', icon: <Swords size={14} /> },
  { id: 'creative', label: 'Creative', icon: <Pickaxe size={14} /> },
  { id: 'score_rush', label: 'Score Rush', icon: <Trophy size={14} /> },
]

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
  /** Refetch key for the leaderboards (scores posted, session ready). */
  boardsKey: string
  initialRoom?: string
  initialMode?: GameMode
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onPlayPublic: (mode: Exclude<GameMode, 'tutorial'>) => void
  onPlayPrivate: (code: string, mode: Exclude<GameMode, 'tutorial'>) => void
  onChangeName: (name: string) => void
  onRequestFullscreen: () => void
}) {
  const [soloMode, setSoloMode] = useState<Exclude<GameMode, 'tutorial'>>(
    props.initialMode && props.initialMode !== 'tutorial' ? props.initialMode : 'survival',
  )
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

  const handlePlayPublic = () => {
    commitName()
    props.onPlayPublic(soloMode)
  }

  const handleJoinPrivate = () => {
    commitName()
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    const code = clean.length >= 4 ? clean : randomRoomCode()
    props.onPlayPrivate(code, soloMode)
  }

  const hasCode = joinCode.trim().length >= 4
  const publicWorld = soloMode === 'score_rush' ? undefined : props.profile.worlds[`${soloMode}.world-main`]
  const busy = props.loadingSlot !== null
  const progress = describeWorld(publicWorld)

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
            Welcome to the Goat World. Join the public realm, or make a private room and send
            the code to friends to play together.
          </p>
          <div className="fb-divider" />

          <FbSegmented options={MODES} value={soloMode} onChange={setSoloMode} fullWidth />
          <FbButton variant="primary" size="lg" style={{ width: '100%' }} onClick={handlePlayPublic} disabled={busy}>
            <Play size={16} fill="currentColor" />
            <span>{busy ? 'Loading…' : 'Join Public Realm'}</span>
          </FbButton>
          {progress && (
            <div className="mb-world-line">
              <span aria-hidden="true">✦</span>
              <span>Your realm progress · {progress}</span>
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
              <span>{hasCode ? `Join ${joinCode.trim()}` : 'Create Private Room'}</span>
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
          <Leaderboards refreshKey={props.boardsKey} />
        </div>
      </div>
    </div>
  )
}
