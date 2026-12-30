// Keeps private worlds saved. The server saves shared ones itself.

import { useEffect, type RefObject } from 'react'
import type { GameEngine } from '../game/engine'
import { progress } from '../net/progress'
import type { GameSession } from '../session/game-session'
import { getActiveTutorialStep } from '../ui/TutorialOverlay'
import { saveSignature } from './signatures'

const CHECK_EVERY_MS = 2500

/**
 * Saves locally a moment after anything worth keeping changes, uploads at most every 20 s,
 * and saves one last time when the page is hidden or closed.
 */
export function useAutosave(
  sessionRef: RefObject<GameSession | null>,
  startedRef: RefObject<boolean>,
): void {
  useEffect(() => {
    let lastSignature = ''
    let lastEngine: GameEngine | null = null

    const privateEngine = () => {
      const session = sessionRef.current
      return session && !session.shared && startedRef.current ? session.engine : null
    }

    const check = () => {
      const engine = privateEngine()
      if (!engine) return
      if (engine.mode === 'tutorial' && getActiveTutorialStep(engine).allDone) progress.markTutorialDone()
      const signature = saveSignature(engine)
      if (signature === lastSignature && engine === lastEngine) {
        progress.syncIfDue(engine)
        return
      }
      lastSignature = signature
      lastEngine = engine
      progress.saveWorld(engine, { remote: 'due' })
      progress.recordEngine(engine)
    }

    const saveNow = () => {
      const engine = privateEngine()
      if (engine) progress.saveWorld(engine, { remote: 'unload' })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') saveNow()
    }

    const timer = setInterval(check, CHECK_EVERY_MS)
    window.addEventListener('pagehide', saveNow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', saveNow)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [sessionRef, startedRef])
}
