// One simulation and drawing pass per display refresh, and a React update only when something
// the interface shows has changed.

import { useEffect, type RefObject } from 'react'
import { audio } from '../assets/audio'
import type { GameEngine } from '../game/engine'
import type { GameRenderer } from '../game/renderer'
import { playerAccount } from '../sdk/player-account'
import type { GameSession } from '../session/game-session'
import { getActiveTutorialStep } from '../ui/TutorialOverlay'
import { hudSignature } from './signatures'
import { IDLE_INPUT, type GameControls } from './use-game-controls'

const HUD_CHECK_SEC = 0.1
const TELEMETRY_SEC = 30

interface GameLoopRefs {
  session: RefObject<GameSession | null>
  canvas: RefObject<HTMLCanvasElement | null>
  renderer: RefObject<GameRenderer>
  started: RefObject<boolean>
  panelOpen: RefObject<boolean>
  tutorialVisible: RefObject<boolean>
}

function fitToWindow(canvas: HTMLCanvasElement): void {
  if (canvas.width === window.innerWidth && canvas.height === window.innerHeight) return
  canvas.width = window.innerWidth
  canvas.height = window.innerHeight
}

function findTutorialBeacon(engine: GameEngine) {
  const { step } = getActiveTutorialStep(engine)
  return step ? engine.getTutorialBeacon(step.id) : null
}

function reportPlayStyle(engine: GameEngine): void {
  const { telemetry, player } = engine
  playerAccount.track('human_style', {
    deepestPlane: telemetry.deepestPlaneReached,
    highestPlane: telemetry.highestPlaneReached,
    laddersBuilt: telemetry.laddersBuilt,
    tilesMined: telemetry.tilesMined,
    itemsCrafted: telemetry.itemsCrafted,
    score: player.score,
  })
  void playerAccount.flushTelemetry(engine.getBotKPIs() as unknown as Record<string, unknown>[])
}

export function useGameLoop(
  refs: GameLoopRefs,
  { takeInput, pointer }: Pick<GameControls, 'takeInput' | 'pointer'>,
  onHudChanged: () => void,
): void {
  const { session, canvas, renderer, started, panelOpen, tutorialVisible } = refs

  useEffect(() => {
    let rafId = 0
    let lastTs = performance.now()
    let sinceHudCheck = 0
    let sinceTelemetry = 0
    let lastSignature = ''
    let lastSession: GameSession | null = null

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame)
      const dt = Math.min(0.033, Math.max(0.002, (now - lastTs) / 1000))
      lastTs = now
      sinceHudCheck += dt
      sinceTelemetry += dt

      const current = session.current
      const view = canvas.current
      if (!current) return
      const { engine } = current
      if (current !== lastSession) {
        // Rejoining a world can look just like leaving it, yet the interface was drawn before
        // this session's first frame filled it in.
        lastSession = current
        lastSignature = ''
        sinceHudCheck = HUD_CHECK_SEC
      }

      const playing = started.current && !panelOpen.current
      const mouse = playing ? pointer() : null
      const hoverTile = mouse && view ? renderer.current.screenToTile(mouse.x, mouse.y, view) : null
      const input = takeInput()
      const targetTile = hoverTile && engine.getTargetTile(engine.player, hoverTile)
      current.frame(now, dt, playing ? { ...input, targetTile } : IDLE_INPUT)
      audio.setMusicTheme(engine.musicTheme())

      if (view) {
        fitToWindow(view)
        const guided = playing && engine.mode === 'tutorial' && tutorialVisible.current
        renderer.current.render(view, engine, {
          showCursor: playing,
          hoverTile,
          tutorialBeacon: guided ? findTutorialBeacon(engine) : null,
        })
      }

      if (sinceHudCheck >= HUD_CHECK_SEC) {
        sinceHudCheck = 0
        const signature = hudSignature(engine, tutorialVisible.current)
        if (signature !== lastSignature) {
          lastSignature = signature
          onHudChanged()
        }
      }
      if (started.current && sinceTelemetry >= TELEMETRY_SEC) {
        sinceTelemetry = 0
        reportPlayStyle(engine)
      }
    }

    rafId = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(rafId)
  }, [session, canvas, renderer, started, panelOpen, tutorialVisible, takeInput, pointer, onHudChanged])
}
