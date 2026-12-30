import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { handleActorEvent, type EventScreens, type FeedbackPrompt } from './app/actor-events'
import { useAutosave } from './app/use-autosave'
import { useGameControls } from './app/use-game-controls'
import { useGameLoop } from './app/use-game-loop'
import { audio } from './assets/audio'
import { discordClientId } from './config'
import { GameRenderer } from './game/renderer'
import { isPrivateSlot, restoreWorld, slotFor, type WorldSave } from './game/save'
import type { GameMode, StationType } from './game/types'
import { progress } from './net/progress'
import type { SharedMode } from './net/room-protocol'
import {
  connectDiscord,
  discordRoomCode,
  isInDiscordActivity,
  takeDiscordSessionToken,
  type DiscordIdentity,
} from './sdk/discord'
import { gameSdk, type BridgeInitState } from './sdk/freebuff-game-sdk'
import type { ConnectionStatus, GameSession } from './session/game-session'
import { LocalSession } from './session/local-session'
import { RoomSession } from './session/room-session'
import { FeedbackModal } from './ui/FeedbackModal'
import { Hud, type ActivePanel } from './ui/Hud'
import { GamePanels } from './ui/Panels'
import { TitleOverlay } from './ui/TitleOverlay'
import { getActiveTutorialStep, HelpModal, TutorialCard } from './ui/TutorialOverlay'

const TUTORIAL_STORAGE_KEY = 'minicraft_skyward_tutorial_v3'

/** The server records a player's bests just after they leave; read them once it has. */
const REFRESH_AFTER_ROOM_MS = 500

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rendererRef = useRef<GameRenderer>(new GameRenderer())
  const sessionRef = useRef<GameSession | null>(null)
  /** A new guest name still on its way to the server, which reads names from the session. */
  const renamingRef = useRef<Promise<void> | null>(null)

  const [sdkState, setSdkState] = useState<BridgeInitState>(() => gameSdk.getState())
  const [discordUser, setDiscordUser] = useState<DiscordIdentity | null>(null)
  // Inside a Discord Activity the game name is always the Discord name; there is no name choice.
  const [inDiscord] = useState(() => isInDiscordActivity())
  const [discordStatus, setDiscordStatus] = useState<'idle' | 'connecting' | 'ready' | 'failed'>(() =>
    isInDiscordActivity() ? 'connecting' : 'idle',
  )
  const [started, setStarted] = useState(false)
  const [panel, setPanel] = useState<ActivePanel>(null)
  const [station, setStation] = useState<StationType>('hand')
  const [activeChestId, setActiveChestId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [tickVersion, setTickVersion] = useState(0)
  const [roomLabel, setRoomLabel] = useState('tutorial-island')
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('offline')
  const [muted, setMuted] = useState(() => progress.profile.settings.muted)
  const [musicOn, setMusicOn] = useState(() => progress.profile.settings.music)
  const [, setProfileVersion] = useState(progress.version)
  const [loadingWorld, setLoadingWorld] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<FeedbackPrompt | null>(null)
  const [isTouch, setIsTouch] = useState(false)
  const [tutorialVisible, setTutorialVisible] = useState<boolean>(true)
  // Forest (dark) by default, Meadow (light) on toggle; saved with the player's settings.
  const [theme, setTheme] = useState<'dark' | 'light'>(() => progress.profile.settings.theme)

  const startedRef = useRef(started)
  const panelOpenRef = useRef(false)
  const tutorialVisibleRef = useRef(tutorialVisible)
  useEffect(() => {
    startedRef.current = started
  }, [started])
  useEffect(() => {
    panelOpenRef.current = panel !== null
  }, [panel])
  useEffect(() => {
    tutorialVisibleRef.current = tutorialVisible
  }, [tutorialVisible])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    let appliedSettingsAt = progress.profile.settings.at
    const unsub = progress.subscribe(() => {
      setProfileVersion(progress.version)
      // A newer settings choice from the server (another device) applies once it lands.
      const st = progress.profile.settings
      if (st.at > appliedSettingsAt) {
        appliedSettingsAt = st.at
        setTheme(st.theme)
        setMuted(st.muted)
        setMusicOn(st.music)
        audio.setMuted(st.muted)
        audio.setMusicEnabled(st.music)
      }
    })
    audio.setMuted(progress.profile.settings.muted)
    audio.setMusicEnabled(progress.profile.settings.music)
    void progress.init()
    return unsub
  }, [])

  const showToast = useCallback((msg: string) => setToast(msg), [])
  const refreshHud = useCallback(() => setTickVersion((v) => v + 1), [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    // Only enable touch D-pad on actual coarse-pointer mobile/tablet devices, never desktop laptops!
    const coarse =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches)
    setIsTouch(coarse)
    // Back from the Discord website sign-in (/api/discord/callback): take the session token
    // out of the URL fragment at once, before any request can stall.
    const sessionToken = takeDiscordSessionToken()
    const unsub = gameSdk.subscribe(setSdkState)
    void gameSdk.init().then(async (st) => {
      sessionRef.current?.setIdentity(st.player.userId, st.player.handle, st.player.displayName)
      if (st.params.room) {
        gameSdk.track('invite_joined', { room: st.params.room })
      }
      // Adopt the Discord session as this browser's session; the Discord name stays locked.
      if (sessionToken && !st.player.authenticated) {
        const ok = await gameSdk.adoptSessionToken(sessionToken)
        const next = gameSdk.getState()
        if (ok) {
          sessionRef.current?.setIdentity(next.player.userId, next.player.handle, next.player.displayName)
          showToast(`Signed in as ${next.player.displayName}`)
        } else {
          showToast('Discord sign-in failed. Try again.')
        }
      }
    })
    // Inside a Discord Activity: sign in with Discord. The server checks the Discord
    // token and takes the player id, handle and game name from the Discord account.
    void connectDiscord().then(async (du) => {
      if (!du) {
        if (isInDiscordActivity()) setDiscordStatus('failed')
        return
      }
      const ok = await gameSdk.signInWithDiscord(du.accessToken)
      if (!ok) {
        setDiscordStatus('failed')
        return
      }
      setDiscordUser(du)
      const st = gameSdk.getState()
      sessionRef.current?.setIdentity(st.player.userId, st.player.handle, st.player.displayName)
      setDiscordStatus('ready')
    })
    return () => {
      unsub()
    }
  }, [])

  // Keep the running world's player in step with the identity (e.g. a late Discord or Freebuff sign-in).
  useEffect(() => {
    if (!sdkState.ready) return
    const { userId, handle, displayName } = sdkState.player
    sessionRef.current?.setIdentity(userId, handle, displayName)
  }, [sdkState.ready, sdkState.player.userId, sdkState.player.handle, sdkState.player.displayName])

  const openCraftingPanel = useCallback((st: StationType) => {
    sessionRef.current?.noteCraftOpened()
    setStation(st)
    setPanel('craft')
  }, [])

  const screens = useMemo<EventScreens>(
    () => ({
      toast: showToast,
      openStation: openCraftingPanel,
      openChest: (chestId) => {
        setActiveChestId(chestId)
        setPanel('chest')
      },
      openTrader: () => setPanel('trader'),
      askFeedback: setFeedback,
    }),
    [showToast, openCraftingPanel],
  )

  /** Shows another world, closing the one before it. */
  const showSession = useCallback(
    (session: GameSession, label: string) => {
      const previous = sessionRef.current
      if (previous !== session) previous?.stop()
      sessionRef.current = session
      setRoomLabel(label)
      refreshHud()
    },
    [refreshHud],
  )

  const bootLocal = useCallback(
    (mode: GameMode, worldId: string, save: WorldSave | null) => {
      const { player, params } = gameSdk.getState()
      // A private world regrows from its saved seed, so its saved edits line up.
      const savedSeed = save && isPrivateSlot(save.slot) ? save.seed : null
      const session: LocalSession = new LocalSession(
        {
          worldId,
          seed: savedSeed ?? params.seed ?? worldId,
          mode,
          playerId: player.userId,
          handle: player.handle,
          displayName: player.displayName,
        },
        { onEvent: (event) => handleActorEvent(session, event, screens) },
      )
      if (save && !restoreWorld(session.engine, save)) {
        showToast('Could not load your saved world, starting fresh')
      }
      showSession(session, worldId)
      setConnStatus('offline')
      return session
    },
    [screens, showSession, showToast],
  )

  useEffect(() => {
    if (!sessionRef.current) bootLocal('tutorial', 'tutorial-island', null)
    return () => {
      sessionRef.current?.stop()
      sessionRef.current = null
    }
  }, [bootLocal])

  const togglePanel = useCallback(
    (next: Exclude<ActivePanel, null>) => {
      if (next === 'craft' && panel !== 'craft') openCraftingPanel('hand')
      else setPanel((current) => (current === next ? null : next))
    },
    [panel, openCraftingPanel],
  )

  const selectHotbar = useCallback(
    (index: number) => {
      sessionRef.current?.selectHotbar(index)
      refreshHud()
    },
    [refreshHud],
  )

  const controls = useGameControls(startedRef, panelOpenRef, {
    onClosePanel: () => setPanel(null),
    onTogglePanel: togglePanel,
    onSelectHotbar: selectHotbar,
  })
  useGameLoop(
    {
      session: sessionRef,
      canvas: canvasRef,
      renderer: rendererRef,
      started: startedRef,
      panelOpen: panelOpenRef,
      tutorialVisible: tutorialVisibleRef,
    },
    controls,
    refreshHud,
  )
  useAutosave(sessionRef, startedRef)

  /** Saves the world being left, wherever that has to happen. */
  const leaveCurrentWorld = useCallback(() => {
    const session = sessionRef.current
    if (!session || !startedRef.current) return
    if (session.shared) {
      session.stop()
      setTimeout(() => void progress.refresh(), REFRESH_AFTER_ROOM_MS)
    } else {
      progress.saveWorld(session.engine, { remote: 'now' })
    }
  }, [])

  const returnToMenu = useCallback(() => {
    leaveCurrentWorld()
    setPanel(null)
    setFeedback(null)
    setStarted(false)
  }, [leaveCurrentWorld])

  /** Loads the player's save for a world (local or server, whichever is newer), then boots it. */
  const loadSaveFor = async (mode: GameMode, worldId: string): Promise<WorldSave | null> => {
    const slot = slotFor(mode, worldId)
    if (!slot) return null
    setLoadingWorld(slot)
    try {
      return await progress.loadWorld(slot)
    } finally {
      setLoadingWorld(null)
    }
  }

  const beginPlaying = (session: GameSession, showTutorial: boolean) => {
    const { worldId, mode } = session.engine
    setPanel(null)
    setTutorialVisible(showTutorial)
    setStarted(true)
    gameSdk.syncParams({
      world: worldId.startsWith('world-') ? worldId : undefined,
      room: worldId.startsWith('room-') ? worldId.slice(5) : undefined,
      mode,
    })
    gameSdk.track('session_start', { worldId, mode, includeBots: false })
  }

  const startTutorial = async () => {
    audio.unlock()
    if (loadingWorld) return
    leaveCurrentWorld()
    const save = await loadSaveFor('tutorial', 'tutorial-island')
    let session = bootLocal('tutorial', 'tutorial-island', save)
    // A finished tutorial starts over; an unfinished one carries on where it stopped.
    if (save && getActiveTutorialStep(session.engine).allDone) {
      void progress.deleteWorld('tutorial.solo')
      session = bootLocal('tutorial', 'tutorial-island', null)
    }
    beginPlaying(session, true)
  }

  const startSoloWorld = async (mode: SharedMode) => {
    audio.unlock()
    if (loadingWorld) return
    leaveCurrentWorld()
    const worldId = `solo-${mode}`
    const save = await loadSaveFor(mode, worldId)
    beginPlaying(bootLocal(mode, worldId, save), false)
  }

  const startSharedWorld = async (worldId: string, mode: SharedMode) => {
    audio.unlock()
    if (loadingWorld) return
    setLoadingWorld(`${mode}.${worldId}`)
    await gameSdk.init()
    await renamingRef.current
    const session: RoomSession = new RoomSession(
      { worldId, mode, getToken: () => gameSdk.getState().player.token ?? undefined },
      {
        onEvent: (event) => handleActorEvent(session, event, screens),
        onStatus: setConnStatus,
        onRefused: (message) => {
          showToast(message)
          returnToMenu()
        },
      },
    )
    try {
      await session.join()
      showSession(session, worldId)
      beginPlaying(session, false)
    } catch (error) {
      session.stop()
      showToast(error instanceof Error && error.message ? error.message : 'Could not reach the world.')
    } finally {
      setLoadingWorld(null)
    }
  }

  const session = sessionRef.current
  const engine = session?.engine ?? null

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    progress.setSettings({ theme: next })
  }

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const session = sessionRef.current
    if (!started || panel || !session || !canvasRef.current) return
    audio.unlock()
    const button = e.button === 2 ? 'right' : 'left'
    controls.pressPointer(e.clientX, e.clientY, button)
    const { tx, ty } = rendererRef.current.screenToTile(e.clientX, e.clientY, canvasRef.current)
    session.click(tx, ty, button)
    refreshHud()
  }

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!started || panel || !engine) return
    selectHotbar((engine.player.hotbarIndex + (e.deltaY > 0 ? 1 : -1) + 9) % 9)
  }

  const handleDismissTutorial = () => {
    setTutorialVisible(false)
    try {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1')
    } catch {
      // ignore storage errors
    }
  }

  const handleEquipItemId = (itemId: string) => {
    const index = engine?.player.inventory.findIndex((it) => it.id === itemId) ?? -1
    if (index < 0) return
    session?.equipSlot(index)
    refreshHud()
  }

  const handleCopyInvite = async () => {
    const res = await gameSdk.copyInviteLink({
      world: roomLabel.startsWith('world-') ? roomLabel : undefined,
      room: roomLabel.startsWith('room-') ? roomLabel.slice(5) : undefined,
      mode: engine?.mode ?? 'survival',
    })
    showToast(res.ok ? 'Invite link copied' : res.url)
  }

  let objectiveAngleRad: number | null = null
  let objectiveLabel: string | null = null
  if (started && engine && engine.mode === 'tutorial' && tutorialVisible && !panel) {
    const tut = getActiveTutorialStep(engine)
    if (tut.step) {
      const b = engine.getTutorialBeacon(tut.step.id)
      if (b) {
        objectiveLabel = b.label
        const dx = b.tx * 16 + 8 - engine.player.x
        const dy = b.ty * 16 + 8 - engine.player.y
        if (Math.hypot(dx, dy) > 12) {
          objectiveAngleRad = Math.atan2(dy, dx)
        }
      }
    }
  }

  // In Discord the name stays locked to the Discord account. While sign-in runs the start
  // buttons wait, so a game never starts under an old guest name. If Discord sign-in
  // fails or times out, the game falls back to a normal guest who can pick a name.
  // A Discord account can come from the Activity sign-in or from the website Discord login.
  const isDiscordAccount =
    sdkState.player.authenticated && sdkState.player.userId.startsWith('discord:')
  const discordPending = discordStatus === 'connecting'
  const titleNameFromDiscord = isDiscordAccount || (inDiscord && discordStatus !== 'failed')
  const titleName = discordPending ? 'Signing in…' : sdkState.player.displayName

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        onPointerMove={(e) => controls.movePointer(e.clientX, e.clientY)}
        onPointerDown={handleCanvasPointerDown}
        onWheel={handleCanvasWheel}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          touchAction: 'none',
          cursor: 'default',
        }}
      />

      {!started && engine && (
        <TitleOverlay
          playerName={titleName}
          nameFromFreebuff={sdkState.player.authenticated && !isDiscordAccount}
          profile={progress.profile}
          loadingSlot={loadingWorld ?? (discordPending ? 'discord' : null)}
          boardsKey={`${sdkState.ready ? sdkState.player.userId : 'anon'}:${progress.scoresVersion}`}
          initialRoom={
            sdkState.params.room
              ? `room-${sdkState.params.room}`
              : discordRoomCode(discordUser?.channelId)
                ? `room-${discordRoomCode(discordUser?.channelId)}`
                : undefined
          }
          nameFromDiscord={titleNameFromDiscord}
          avatarUrl={discordUser?.avatarUrl ?? null}
          discordLoginUrl={
            !inDiscord && !sdkState.inIframe && !sdkState.player.authenticated && discordClientId()
              ? '/api/discord/login'
              : undefined
          }
          initialMode={
            sdkState.params.mode === 'score_rush' ||
            sdkState.params.mode === 'creative' ||
            sdkState.params.mode === 'survival'
              ? sdkState.params.mode
              : undefined
          }
          autoFullscreen={sdkState.autoFullscreenRequested}
          theme={theme}
          onToggleTheme={toggleTheme}
          onPlayPublic={(mode) => void startSharedWorld('world-main', mode)}
          onPlayPrivate={(code, mode) => void startSharedWorld(`room-${code}`, mode)}
          onChangeName={(name) => {
            if (titleNameFromDiscord || name.trim() === gameSdk.getState().player.displayName) return
            renamingRef.current = gameSdk.setDisplayName(name)
          }}
          onRequestFullscreen={() => gameSdk.requestFullscreen('inline')}
        />
      )}

      {started && session && engine && (
        <Hud
          engine={engine}
          renderer={rendererRef.current}
          tickVersion={tickVersion}
          activePanel={panel}
          roomLabel={roomLabel}
          connectionStatus={connStatus}
          isMultiplayer={session.shared}
          muted={muted}
          musicOn={musicOn}
          theme={theme}
          isTouch={isTouch}
          onOpenPanel={(next) => {
            if (next) togglePanel(next)
            else setPanel(null)
          }}
          onSelectHotbar={selectHotbar}
          onCopyInvite={() => void handleCopyInvite()}
          onReturnToMenu={returnToMenu}
          onToggleMute={() => {
            const next = !muted
            setMuted(next)
            audio.setMuted(next)
            progress.setSettings({ muted: next })
          }}
          onToggleMusic={() => {
            const next = !musicOn
            setMusicOn(next)
            audio.setMusicEnabled(next)
            progress.setSettings({ music: next })
          }}
          onToggleTheme={toggleTheme}
          onFullscreen={() => gameSdk.requestFullscreen('inline')}
          onSendChat={(text) => {
            session.sendChat(text)
            refreshHud()
          }}
          onTouchInput={controls.touch}
        />
      )}

      {started && session && engine && engine.mode === 'tutorial' && tutorialVisible && !panel && (
        <TutorialCard
          engine={engine}
          pressedKeys={controls.pressedKeys}
          objectiveAngleRad={objectiveAngleRad}
          objectiveLabel={objectiveLabel}
          isTouch={isTouch}
          onDismiss={handleDismissTutorial}
          onEquipItemId={handleEquipItemId}
          onOpenCraft={() => openCraftingPanel('hand')}
          onStartOpenWorld={() => startSoloWorld('survival')}
        />
      )}

      {started && session && engine && panel === 'help' && (
        <HelpModal
          pressedKeys={controls.pressedKeys}
          onClose={() => setPanel(null)}
          onStartTutorialIsland={startTutorial}
        />
      )}

      {started && session && engine && panel && panel !== 'help' && (
        <GamePanels
          panel={panel}
          engine={engine}
          renderer={rendererRef.current}
          station={station}
          activeChest={activeChestId ? engine.findChest(activeChestId) : null}
          tickVersion={tickVersion}
          boardsKey={`${sdkState.player.userId}:${progress.scoresVersion}`}
          onSelectStation={setStation}
          onCraft={(id) => {
            session.craft(id)
            refreshHud()
          }}
          onTrade={(id) => {
            session.trade(id)
            refreshHud()
          }}
          onEquipOrUse={(index) => {
            session.useSlot(index)
            refreshHud()
          }}
          onMoveChestItem={(itemId, direction) => {
            if (activeChestId) session.moveChestItem(activeChestId, itemId, direction)
            refreshHud()
          }}
          onClose={() => setPanel(null)}
        />
      )}

      {started && feedback && (
        <FeedbackModal
          title={feedback.title}
          subtitle={feedback.subtitle}
          context={feedback.context}
          subscribed={sdkState.subscribed}
          onSubmit={(rep) => void gameSdk.submitFeedback(rep)}
          onSubscribe={() => {
            gameSdk.promptSubscribe('Get notified when new Adventures of the Almighty bosses and biomes drop')
            showToast('Subscribed to updates')
          }}
          onClose={() => setFeedback(null)}
        />
      )}

      {toast && (
        <div
          className="mc-outline-text"
          role="status"
          style={{
            position: 'fixed',
            bottom: 132,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            fontSize: 13,
            fontWeight: 700,
            color: '#ffe156',
            pointerEvents: 'none',
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}
