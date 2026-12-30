import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Backpack,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Crown,
  Hammer,
  Hand,
  HelpCircle,
  Home,
  Link2,
  Maximize2,
  MessageSquare,
  Moon,
  Music,
  Send,
  Sun,
  Sword,
  Timer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from 'lucide-react'
import type { GameEngine } from '../game/engine'
import { getItemDef } from '../game/items'
import { BOSS_LEVEL, MAX_PLAYER_LEVEL, xpProgress01, xpToNext } from '../game/levels'
import type { GameRenderer } from '../game/renderer'
import { formatPlaneLabel, PLANE_META } from '../game/types'
import { ItemTooltip, itemHoverHandlers, type ItemHover } from './ItemTooltip'
import { FbButton } from './primitives'

export type ActivePanel =
  | null
  | 'bag'
  | 'craft'
  | 'chest'
  | 'trader'
  | 'roster'
  | 'quests'
  | 'leaderboard'
  | 'help'

function getEquippedActionHint(
  carryingFurniture: string | null,
  def: ReturnType<typeof getItemDef> | null,
): string {
  if (carryingFurniture) return 'Right-click or Space to set down'
  if (!def) return 'Left-click or Space to gather'
  if (def.id === 'ladder_item') return 'Right-click grass to place, E to climb'
  if (def.id === 'boat_item') return 'Right-click water to board boat'
  if (def.placesTile !== undefined) return 'Right-click to place block'
  if (def.placesFurniture) return 'Right-click to place station'
  if (def.toolKind === 'axe') return 'Hold Left-click to chop trees'
  if (def.toolKind === 'pickaxe') return 'Hold Left-click to mine stone & ore'
  if (def.toolKind === 'sword') return 'Left-click to attack'
  if (def.toolKind === 'bow') return 'Left-click to shoot arrow'
  if (def.toolKind === 'hoe') return 'Left-click grass to till soil'
  if (def.toolKind === 'glove') return 'Left-click station to pick up'
  if (def.category === 'food') return 'Left-click to eat'
  if (def.category === 'potion') return 'Left-click to drink'
  if (def.category === 'armor') return 'Left-click to equip armor'
  return 'Press C to craft with this'
}

function formatUnstuckWait(remaining: number): string {
  const left = Math.max(0, Math.ceil(remaining))
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

function UnstuckButton(props: { remaining: number; onUnstuck: () => void }) {
  const waiting = props.remaining > 0
  const wait = formatUnstuckWait(props.remaining)
  const label = waiting ? `Unstuck ${wait}` : 'Unstuck'
  return (
    <FbButton
      variant="secondary"
      size="sm"
      disabled={waiting}
      onClick={props.onUnstuck}
      title={waiting ? `Ready in ${wait}` : 'Move two squares right'}
      ariaLabel={label}
    >
      {label}
    </FbButton>
  )
}

export function Hud(props: {
  engine: GameEngine
  renderer: GameRenderer
  tickVersion: number
  activePanel: ActivePanel
  roomLabel: string
  connectionStatus: string
  isMultiplayer: boolean
  muted: boolean
  musicOn: boolean
  theme: 'dark' | 'light'
  isTouch: boolean
  onOpenPanel: (panel: ActivePanel) => void
  onSelectHotbar: (index: number) => void
  onCopyInvite: () => void
  onReturnToMenu: () => void
  onToggleMute: () => void
  onToggleMusic: () => void
  onToggleTheme: () => void
  onFullscreen: () => void
  onSendChat: (text: string) => void
  onUnstuck: () => void
  onTouchInput: (
    key: 'up' | 'down' | 'left' | 'right' | 'action' | 'interact',
    pressed: boolean,
  ) => void
}) {
  const { engine, renderer } = props
  const player = engine.player
  const minimapRef = useRef<HTMLCanvasElement | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatText, setChatText] = useState('')
  const [itemHover, setItemHover] = useState<ItemHover | null>(null)

  useEffect(() => {
    if (minimapRef.current) {
      renderer.renderMinimap(minimapRef.current, engine)
    }
  }, [props.tickVersion, engine, renderer])

  const hudIcons = useMemo(() => {
    const raw = renderer.getHudIcons()
    if (!raw) return null
    return {
      heartFull: raw.heartFull.toDataURL(),
      heartHalf: raw.heartHalf.toDataURL(),
      heartEmpty: raw.heartEmpty.toDataURL(),
      hungerFull: raw.hungerFull.toDataURL(),
      hungerEmpty: raw.hungerEmpty.toDataURL(),
      bubbleFull: raw.bubbleFull.toDataURL(),
      armorFull: raw.armorFull.toDataURL(),
    }
  }, [renderer])

  // Online is people only (you and anyone in your world); bots are listed, not counted.
  const rosterCount = engine.getOnlineRoster().filter((r) => r.kind !== 'bot').length
  const activeQuest =
    engine.quests.find((q) => !q.completed) ?? engine.quests[engine.quests.length - 1]
  const nearbyBoss = engine.bosses.find(
    (b) =>
      !b.defeated &&
      b.plane === player.plane &&
      Math.hypot(b.x - player.x, b.y - player.y) < 320,
  )
  const equipped = engine.getEquippedItem(player)
  const equippedDef = equipped ? getItemDef(equipped.id) : null
  const isNight = engine.dayTime01 >= 0.62 && engine.dayTime01 <= 0.92
  const planeLabel = formatPlaneLabel(player.plane)
  const planeTitle = PLANE_META[player.plane].name

  const heartSlots = Math.ceil(player.maxHp / 2)
  const hungerSlots = Math.ceil(player.maxHunger / 2)
  const energyPct = Math.max(0, Math.min(100, (player.stamina / Math.max(1, player.maxStamina)) * 100))
  const energyLow = energyPct < 26
  const armorCount = player.armor
    ? player.armor === 'leather'
      ? 3
      : player.armor === 'snake'
        ? 4
        : player.armor === 'iron'
          ? 6
          : player.armor === 'gold'
            ? 7
            : player.armor === 'gem'
              ? 8
              : 10
    : 0

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (chatText.trim()) props.onSendChat(chatText)
    setChatText('')
    // Close the box after sending, or the next movement keys type into it.
    setChatOpen(false)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 20 }}>
      {/* TOP-LEFT: plane, time of day, score and the active quest */}
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 14,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 7,
          pointerEvents: 'auto',
        }}
      >
        <div
          className="mc-outline-text"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: '#ffffff',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          <span title={planeTitle}>{planeLabel}</span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              color: isNight ? '#b5ccff' : '#ffe156',
              filter: 'drop-shadow(1px 1px 0 #000)',
            }}
            title={isNight ? 'Night' : 'Day'}
          >
            {isNight ? <Moon size={14} /> : <Sun size={14} />}
          </span>
          <span className="fb-mono" style={{ color: '#ffe156' }}>
            Score {player.score}
          </span>
          {engine.mode === 'score_rush' && (
            <span
              className="fb-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                color: '#ff7d6b',
              }}
            >
              <Timer size={14} />
              {Math.floor(engine.scoreRushRemainingSec / 60)}:
              {String(Math.floor(engine.scoreRushRemainingSec % 60)).padStart(2, '0')}
            </span>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 168,
            pointerEvents: 'none',
          }}
          aria-label={
            player.level >= MAX_PLAYER_LEVEL
              ? `Level ${player.level}`
              : `Level ${player.level}, ${player.xp} of ${xpToNext(player.level)} experience`
          }
        >
          <span
            className="mc-outline-text"
            style={{
              color: '#ffe156',
              fontSize: 12,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            Lv {player.level}
          </span>
          <div className="mc-xp-track" style={{ flex: 1 }}>
            <div
              className="mc-xp-fill"
              style={{ width: `${(xpProgress01(player.level, player.xp) * 100).toFixed(1)}%` }}
            />
          </div>
        </div>

        {/* Active quest (solo and multiplayer; the tutorial has its own guide) */}
        {activeQuest && engine.mode !== 'tutorial' && (
          <FbButton
            variant="secondary"
            size="sm"
            onClick={() => props.onOpenPanel('quests')}
            style={{ maxWidth: 250 }}
          >
            <Compass size={13} style={{ color: '#ffe156' }} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {activeQuest.title}
            </span>
            <span className="fb-mono" style={{ color: '#ffe156' }}>
              {activeQuest.progress}/{activeQuest.target}
            </span>
          </FbButton>
        )}
      </div>

      {/* TOP-CENTER: boss bar */}
      {nearbyBoss && (
        <div
          style={{
            position: 'absolute',
            top: 14,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(360px, 52vw)',
            zIndex: 25,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <div
            className="mc-outline-text"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              color: '#ffffff',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            <Crown size={14} style={{ color: '#ff69b4' }} />
            <span>{nearbyBoss.name}</span>
            <span style={{ color: '#ffe156', fontSize: 11 }}>Lv {BOSS_LEVEL}</span>
            <span style={{ color: '#ffd166', fontSize: 11 }}>Phase {nearbyBoss.phase}</span>
          </div>
          <div
            style={{
              width: '100%',
              height: 10,
              background: '#220b18',
              border: '2px solid #000000',
              boxShadow: '0 2px 0 rgba(0,0,0,0.5)',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.max(0, (nearbyBoss.hp / nearbyBoss.maxHp) * 100)}%`,
                background: 'linear-gradient(to bottom, #ff70b8 0%, #d42074 45%, #8a0f49 100%)',
                transition: 'width 120ms linear',
              }}
            />
          </div>
        </div>
      )}

      {/* TOP-RIGHT: controls + minimap */}
      <div className="mb-hud-right">
        <div className="fb-dock" role="toolbar" aria-label="Game controls">
          <button
            type="button"
            className="fb-dock-tool"
            data-active={props.activePanel === 'bag' ? 'true' : undefined}
            onClick={() => props.onOpenPanel('bag')}
            title="Inventory (B)"
          >
            <Backpack size={15} />
            <span className="mb-dock-label">Bag</span>
          </button>
          <button
            type="button"
            className="fb-dock-tool"
            data-active={props.activePanel === 'craft' ? 'true' : undefined}
            onClick={() => props.onOpenPanel('craft')}
            title="Crafting (C)"
          >
            <Hammer size={15} />
            <span className="mb-dock-label">Craft</span>
          </button>

          {props.isMultiplayer && (
            <>
              <span className="fb-dock-sep" aria-hidden="true" />
              <button
                type="button"
                className="fb-dock-tool"
                data-active={props.activePanel === 'roster' ? 'true' : undefined}
                onClick={() => props.onOpenPanel('roster')}
                title="Online players"
              >
                <Users size={14} />
                <span className="fb-mono">{rosterCount}</span>
              </button>
              <button
                type="button"
                className="fb-dock-tool icon-only"
                data-active={props.activePanel === 'leaderboard' ? 'true' : undefined}
                onClick={() => props.onOpenPanel('leaderboard')}
                title="Leaderboard"
                aria-label="Leaderboard"
              >
                <Trophy size={14} />
              </button>
              <button
                type="button"
                className="fb-dock-tool"
                onClick={props.onCopyInvite}
                title="Copy invite link"
                aria-label="Copy invite link"
              >
                <Link2 size={14} />
                <span className="mb-dock-label">Invite</span>
              </button>
            </>
          )}

          <span className="fb-dock-sep" aria-hidden="true" />

          <button
            type="button"
            className="fb-dock-tool icon-only"
            aria-pressed={!props.muted}
            onClick={props.onToggleMute}
            title={props.muted ? 'Unmute audio' : 'Mute audio'}
            aria-label={props.muted ? 'Unmute audio' : 'Mute audio'}
          >
            {props.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            className="fb-dock-tool icon-only mb-hud-optional"
            aria-pressed={props.musicOn}
            onClick={props.onToggleMusic}
            title={props.musicOn ? 'Mute music' : 'Play music'}
            aria-label={props.musicOn ? 'Mute music' : 'Play music'}
          >
            <Music size={14} />
          </button>
          <button
            type="button"
            className="fb-dock-tool icon-only mb-hud-optional"
            onClick={props.onToggleTheme}
            title={props.theme === 'dark' ? 'Dawn theme' : 'Dusk theme'}
            aria-label={props.theme === 'dark' ? 'Dawn theme' : 'Dusk theme'}
          >
            {props.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            type="button"
            className="fb-dock-tool icon-only"
            data-active={props.activePanel === 'help' ? 'true' : undefined}
            onClick={() => props.onOpenPanel('help')}
            title="Controls (?)"
            aria-label="Controls"
          >
            <HelpCircle size={14} />
          </button>
          <button
            type="button"
            className="fb-dock-tool icon-only"
            onClick={props.onReturnToMenu}
            title="World menu"
            aria-label="World menu"
          >
            <Home size={14} />
          </button>
          <button
            type="button"
            className="fb-dock-tool icon-only mb-hud-optional"
            onClick={props.onFullscreen}
            title="Fullscreen"
            aria-label="Fullscreen"
          >
            <Maximize2 size={14} />
          </button>
        </div>

        {/* Minimap */}
        <div
          className="mc-panel"
          style={{
            padding: 5,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            borderRadius: 14,
          }}
        >
          <div className="fb-surface-clip">
            <canvas ref={minimapRef} width={96} height={96} className="mb-minimap-canvas" />
          </div>
          <div
            className="mb-minimap-caption"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 2px',
              gap: 6,
              fontSize: 10,
              fontWeight: 700,
              color: 'var(--text)',
            }}
          >
            <span
              className="fb-mono"
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 64,
              }}
            >
              {engine.mode === 'tutorial'
                ? 'Tutorial'
                : !props.isMultiplayer
                  ? 'Solo'
                  : props.roomLabel}
            </span>
            <span
              style={{
                color:
                  props.isMultiplayer && props.connectionStatus === 'connected'
                    ? 'var(--brand-ink)'
                    : 'var(--muted)',
              }}
            >
              {engine.mode === 'tutorial'
                ? 'Island'
                : !props.isMultiplayer
                  ? 'Open'
                  : props.connectionStatus === 'connected'
                    ? 'Live'
                    : 'Reconnecting'}
            </span>
          </div>
        </div>
      </div>

      {/* BOTTOM-LEFT: chat log in multiplayer, and Unstuck beside Help */}
      <div
        className="mb-chat"
        style={{
          position: 'absolute',
          left: 12,
          width: 268,
          pointerEvents: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
        }}
      >
        {!props.isTouch && props.isMultiplayer && (
          <>
          <div
            style={{
              background: 'rgba(26, 11, 46, 0.72)',
              borderRadius: 10,
              padding: '6px 9px',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              maxHeight: 112,
              overflowY: 'auto',
              fontSize: 11,
            }}
          >
            {engine.chat.slice(-6).map((m) => (
              <div key={m.id} className="mc-shadow" style={{ lineHeight: 1.35, color: '#ffffff' }}>
                <span
                  style={{
                    fontWeight: 700,
                    color: m.system ? '#ffe156' : m.isBot ? '#a9d6ff' : '#ffffff',
                  }}
                >
                  &lt;{m.sender}&gt;
                </span>{' '}
                <span>{m.text}</span>
              </div>
            ))}
          </div>

          {chatOpen ? (
            <form onSubmit={handleChatSubmit} style={{ display: 'flex', gap: 4 }}>
              <input
                className="fb-input sm"
                style={{ flex: 1, minWidth: 0 }}
                placeholder="Type chat message..."
                aria-label="Chat message"
                maxLength={140}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') {
                    setChatText('')
                    setChatOpen(false)
                  }
                }}
                autoFocus
              />
              <FbButton type="submit" variant="primary" size="sm" iconOnly title="Send">
                <Send size={13} />
              </FbButton>
            </form>
          ) : (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <FbButton variant="secondary" size="sm" onClick={() => setChatOpen(true)}>
                <MessageSquare size={12} />
                <span>Chat</span>
              </FbButton>
              {(['GG', 'Help'] as const).map((emote) => (
                <FbButton
                  key={emote}
                  variant="secondary"
                  size="sm"
                  onClick={() => props.onSendChat(emote)}
                >
                  {emote}
                </FbButton>
              ))}
              <UnstuckButton remaining={player.unstuckCooldown} onUnstuck={props.onUnstuck} />
            </div>
          )}
          </>
        )}
        {(props.isTouch || !props.isMultiplayer) && (
          <div style={{ display: 'flex', gap: 4 }}>
            <UnstuckButton remaining={player.unstuckCooldown} onUnstuck={props.onUnstuck} />
          </div>
        )}
        {!props.isTouch && props.isMultiplayer && chatOpen && (
          <div style={{ display: 'flex', gap: 4 }}>
            <UnstuckButton remaining={player.unstuckCooldown} onUnstuck={props.onUnstuck} />
          </div>
        )}
      </div>

      {/* BOTTOM-CENTER: hearts, food, energy and the 9-slot hotbar */}
      <div className="mb-vitals">
        {/* Equipped item name and what it does */}
        <div
          className="mc-outline-text"
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'center',
            gap: 8,
            pointerEvents: 'none',
            marginBottom: 1,
          }}
        >
          <span style={{ color: '#ffffff', fontSize: 13, fontWeight: 700 }}>
            {player.carryingFurniture
              ? `Carrying ${player.carryingFurniture.type}`
              : equippedDef
                ? equippedDef.name
                : 'Hands'}
          </span>
          {!props.isTouch && (
            <span style={{ color: '#e9d5ff', fontSize: 11.5, fontWeight: 600 }}>
              {getEquippedActionHint(player.carryingFurniture?.type ?? null, equippedDef)}
            </span>
          )}
        </div>

        {/* Optional Armor (left) & Swimming Bubble Indicator (right) directly above Hearts/Food */}
        {(armorCount > 0 || player.swimming) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 2px',
              pointerEvents: 'none',
            }}
          >
            <div style={{ display: 'flex', gap: 1, alignItems: 'center' }} aria-label="Armor">
              {armorCount > 0 &&
                hudIcons?.armorFull &&
                Array.from({ length: armorCount }, (_, i) => (
                  <img
                    key={i}
                    src={hudIcons.armorFull}
                    width={14}
                    height={14}
                    alt=""
                    style={{ imageRendering: 'pixelated' }}
                  />
                ))}
            </div>
            {player.swimming && (
              <div
                className="mc-outline-text"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  color: '#8ee6ff',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                <Waves size={13} />
                <span>Swimming</span>
                {hudIcons?.bubbleFull &&
                  Array.from({ length: 4 }, (_, i) => (
                    <img
                      key={i}
                      src={hudIcons.bubbleFull}
                      width={13}
                      height={13}
                      alt=""
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ))}
              </div>
            )}
          </div>
        )}

        {/* Hearts (left) and food (right) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 2px',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{ display: 'flex', gap: 1, alignItems: 'center' }}
            aria-label={`Health ${Number.isInteger(player.hp) ? player.hp : player.hp.toFixed(1)} of ${player.maxHp}`}
          >
            {Array.from({ length: heartSlots }, (_, i) => {
              const val = player.hp - i * 2
              const src =
                val >= 2
                  ? hudIcons?.heartFull
                  : val > 0
                    ? hudIcons?.heartHalf
                    : hudIcons?.heartEmpty
              return src ? (
                <img
                  key={i}
                  src={src}
                  width={16}
                  height={16}
                  alt=""
                  style={{ imageRendering: 'pixelated' }}
                />
              ) : null
            })}
          </div>

          <div
            style={{ display: 'flex', gap: 2, alignItems: 'center' }}
            aria-label={`Food ${Math.round(player.hunger)} of ${player.maxHunger}`}
          >
            {Array.from({ length: hungerSlots }, (_, i) => {
              const filled = player.hunger >= (i + 1) * 2 - 0.5
              const src = filled ? hudIcons?.hungerFull : hudIcons?.hungerEmpty
              return src ? (
                <img
                  key={i}
                  src={src}
                  width={16}
                  height={16}
                  alt=""
                  style={{ imageRendering: 'pixelated' }}
                />
              ) : null
            })}
          </div>
        </div>

        {/* Segmented energy bar */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '0 2px',
            pointerEvents: 'none',
          }}
          aria-label={`Energy ${Math.round(energyPct)}%`}
        >
          <span
            className="mc-outline-text"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 10,
              fontWeight: 700,
              color: energyLow ? '#ff7d6b' : '#ffe156',
              letterSpacing: '0.03em',
              flexShrink: 0,
            }}
          >
            <Zap size={12} fill="currentColor" />
            <span>ENERGY</span>
          </span>
          <div className="mc-energy-track" style={{ flex: 1 }}>
            <div
              className={`mc-energy-fill ${energyLow ? 'low' : ''}`}
              style={{ width: `${energyPct.toFixed(1)}%` }}
            />
            <div className="mc-energy-ticks" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} />
              ))}
            </div>
          </div>
          <span
            className="fb-mono mc-outline-text"
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: energyLow ? '#ff7d6b' : '#fff4b8',
              minWidth: 32,
              textAlign: 'right',
              flexShrink: 0,
            }}
          >
            {Math.round(energyPct)}%
          </span>
        </div>

        {/* 9-slot hotbar */}
        <div className="mc-hotbar" role="toolbar" aria-label="Hotbar" style={{ alignSelf: 'center' }}>
          {Array.from({ length: 9 }, (_, i) => {
            const item = player.inventory[i]
            const active = player.hotbarIndex === i
            const iconUrl = item ? renderer.getItemIconDataUrl(item.id) : ''
            const durRatio =
              item?.durability !== undefined && item.maxDurability
                ? item.durability / item.maxDurability
                : null
            return (
              <button
                key={i}
                type="button"
                className={`mc-hotbar-slot ${active ? 'active' : ''}`}
                onClick={() => props.onSelectHotbar(i)}
                aria-label={item ? getItemDef(item.id).name : `Slot ${i + 1}`}
                aria-pressed={active}
                {...itemHoverHandlers(item, setItemHover)}
              >
                <span
                  className="fb-mono"
                  style={{
                    position: 'absolute',
                    top: 2,
                    left: 4,
                    fontSize: 9,
                    color: 'rgba(255,255,255,0.62)',
                    textShadow: '1px 1px 0 #000',
                    lineHeight: 1,
                  }}
                >
                  {i + 1}
                </span>
                {iconUrl && (
                  <img
                    src={iconUrl}
                    width={28}
                    height={28}
                    alt=""
                    style={{ imageRendering: 'pixelated' }}
                  />
                )}
                {item && item.count > 1 && (
                  <span
                    className="fb-mono"
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      right: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#ffffff',
                      textShadow: '1.5px 1.5px 0 #000',
                      lineHeight: 1,
                    }}
                  >
                    {item.count}
                  </span>
                )}
                {durRatio !== null && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 3,
                      left: 5,
                      right: 5,
                      height: 3,
                      background: '#111111',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.round(durRatio * 100)}%`,
                        background:
                          durRatio > 0.5 ? '#58d63e' : durRatio > 0.25 ? '#f2c12e' : '#e03c28',
                      }}
                    />
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* TOUCH CONTROLS */}
      {props.isTouch && (
        <>
          <div className="mb-touch-pad">
            <div />
            <FbButton
              variant="secondary"
              style={{ height: '100%', padding: 0 }}
              onClick={() => {}}
              ariaLabel="Move up"
            >
              <span
                style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('up', true)}
                onPointerUp={() => props.onTouchInput('up', false)}
                onPointerLeave={() => props.onTouchInput('up', false)}
              >
                <ChevronUp size={18} />
              </span>
            </FbButton>
            <div />
            <FbButton
              variant="secondary"
              style={{ height: '100%', padding: 0 }}
              ariaLabel="Move left"
            >
              <span
                style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('left', true)}
                onPointerUp={() => props.onTouchInput('left', false)}
                onPointerLeave={() => props.onTouchInput('left', false)}
              >
                <ChevronLeft size={18} />
              </span>
            </FbButton>
            <div />
            <FbButton
              variant="secondary"
              style={{ height: '100%', padding: 0 }}
              ariaLabel="Move right"
            >
              <span
                style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('right', true)}
                onPointerUp={() => props.onTouchInput('right', false)}
                onPointerLeave={() => props.onTouchInput('right', false)}
              >
                <ChevronRight size={18} />
              </span>
            </FbButton>
            <div />
            <FbButton
              variant="secondary"
              style={{ height: '100%', padding: 0 }}
              ariaLabel="Move down"
            >
              <span
                style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('down', true)}
                onPointerUp={() => props.onTouchInput('down', false)}
                onPointerLeave={() => props.onTouchInput('down', false)}
              >
                <ChevronDown size={18} />
              </span>
            </FbButton>
            <div />
          </div>

          <div className="mb-touch-actions">
            <FbButton
              variant="primary"
              size="lg"
              ariaLabel="Action"
              style={{ minWidth: 68, height: 50 }}
            >
              <span
                style={{ display: 'flex', alignItems: 'center', gap: 5, width: '100%', height: '100%', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('action', true)}
                onPointerUp={() => props.onTouchInput('action', false)}
                onPointerLeave={() => props.onTouchInput('action', false)}
              >
                <Sword size={16} />
                <span>Act</span>
              </span>
            </FbButton>
            <FbButton
              variant="secondary"
              size="lg"
              ariaLabel="Use"
              style={{ minWidth: 68, height: 50 }}
            >
              <span
                style={{ display: 'flex', alignItems: 'center', gap: 5, width: '100%', height: '100%', justifyContent: 'center' }}
                onPointerDown={() => props.onTouchInput('interact', true)}
                onPointerUp={() => props.onTouchInput('interact', false)}
                onPointerLeave={() => props.onTouchInput('interact', false)}
              >
                <Hand size={16} />
                <span>Use</span>
              </span>
            </FbButton>
          </div>
        </>
      )}
      <ItemTooltip hover={itemHover} />
    </div>
  )
}
