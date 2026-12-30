import { useEffect, useRef, useState } from 'react'
import { Play, Users } from 'lucide-react'
import type { PlayerProfile, WorldSummary } from '../game/profile'
import { formatPlaneLabel, type GameMode, type PlaneId } from '../game/types'
import { Leaderboards } from './Leaderboards'
import { FbButton, FbSegmented } from './primitives'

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

const MODES: ReadonlyArray<{ id: Exclude<GameMode, 'tutorial'>; label: string }> = [
  { id: 'survival', label: 'Survival' },
  { id: 'creative', label: 'Creative' },
  { id: 'score_rush', label: 'Score Rush' },
]

export function TitleOverlay(props: {
  /** The name the player chose (as typed), not the lowercased handle. */
  playerName: string
  /** Signed in on Freebuff: the name comes from the account and is not edited here. */
  nameFromFreebuff: boolean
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
  autoFullscreen: boolean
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
  // Freebuff and Discord names are fixed: the field always shows the account name.
  const nameLocked = props.nameFromFreebuff || props.nameFromDiscord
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
    if (props.autoFullscreen) props.onRequestFullscreen()
    props.onPlayPublic(soloMode)
  }

  const handleJoinPrivate = () => {
    commitName()
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    const code = clean.length >= 4 ? clean : randomRoomCode()
    if (props.autoFullscreen) props.onRequestFullscreen()
    props.onPlayPrivate(code, soloMode)
  }

  const hasCode = joinCode.trim().length >= 4
  const publicWorld = soloMode === 'score_rush' ? undefined : props.profile.worlds[`${soloMode}.world-main`]
  const busy = props.loadingSlot !== null

  return (
    <div className="mb-title-screen">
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
          <div className="mb-card-top">
            <div style={{ flex: 1 }} />
            <p className="mb-blurb">
            Welcome to the Goat World. Join the public realm, or make a private room and send
            the code to friends to play together.
          </p>
          </div>
          <div className="fb-divider" />
            {/* <FbButton
              variant="secondary"
              size="sm"
              iconOnly
              onClick={props.onToggleTheme}
              title={props.theme === 'dark' ? 'Meadow theme' : 'Forest theme'}
            >
              {props.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </FbButton>
            <FbButton
              variant="secondary"
              size="sm"
              iconOnly
              onClick={props.onRequestFullscreen}
              title="Fullscreen"
            >
              <Maximize2 size={14} />
            </FbButton> */}
          

          

          <FbSegmented options={MODES} value={soloMode} onChange={setSoloMode} fullWidth />
          <FbButton variant="primary" size="lg" style={{ width: '100%' }} onClick={handlePlayPublic} disabled={busy}>
            <Play size={16} fill="currentColor" />
            <span>{busy ? 'Loading…' : 'Join Public Realm'}</span>
          </FbButton>
          {describeWorld(publicWorld) && (
            <div className="mb-world-line">Your realm progress · {describeWorld(publicWorld)}</div>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              className="fb-input lg fb-mono"
              style={{ width: 120, minWidth: 0, textTransform: 'uppercase' }}
              placeholder="Room code"
              aria-label="Room code"
              maxLength={6}
              value={joinCode}
              onChange={(e) => {
                joinTouched.current = true
                setJoinCode(e.target.value.toUpperCase())
              }}
            />
            <FbButton variant="secondary" size="lg" style={{ flex: 1, minWidth: 0 }} onClick={handleJoinPrivate} disabled={busy}>
              <Users size={15} />
              <span>{hasCode ? `Join ${joinCode.trim()}` : 'Create Private Room'}</span>
            </FbButton>
          </div>

          <div className="fb-divider" />
          <div className="mb-name-row">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
              {props.nameFromFreebuff && <span className="mb-you-tag">Freebuff</span>}
              {props.nameFromDiscord && <span className="mb-you-tag">Discord</span>}
            </span>
            <input
              readOnly={nameLocked}
              title={
                props.nameFromFreebuff
                  ? 'Your Freebuff name'
                  : props.nameFromDiscord
                    ? 'Your Discord name'
                    : undefined
              }
              className="fb-input sm"
              style={{ width: 190, minWidth: 0 }}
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
