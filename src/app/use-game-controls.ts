// Keyboard, mouse and touch, turned into what the player wants to do.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { InputState } from '../game/engine'
import { EMPTY_PRESSED, type PressedInputs } from '../ui/TutorialOverlay'

type HeldKey = 'up' | 'down' | 'left' | 'right' | 'sprint' | 'action'
type TouchKey = HeldKey | 'interact'

const HELD_KEYS: Record<string, HeldKey> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  Space: 'action',
  KeyJ: 'action',
}

/** Keys the tutorial lights up. */
const SHOWN_KEYS: Record<string, keyof PressedInputs> = {
  KeyW: 'w',
  ArrowUp: 'w',
  KeyS: 's',
  ArrowDown: 's',
  KeyA: 'a',
  ArrowLeft: 'a',
  KeyD: 'd',
  ArrowRight: 'd',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
  Space: 'space',
  KeyJ: 'space',
  KeyE: 'e',
  KeyX: 'e',
  KeyC: 'c',
  KeyZ: 'c',
}

const NOTHING_HELD: Record<HeldKey, boolean> = {
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  action: false,
}

export const IDLE_INPUT: InputState = { ...NOTHING_HELD, interact: false, targetTile: null }

export type PanelShortcut = 'bag' | 'craft' | 'quests' | 'help'

export interface ControlHandlers {
  onClosePanel: () => void
  onTogglePanel: (panel: PanelShortcut) => void
  onSelectHotbar: (index: number) => void
}

export interface GameControls {
  pressedKeys: PressedInputs
  /** What is held now plus any taps since the last call. */
  takeInput: () => InputState
  /** Where the mouse points, or null while the keyboard is steering. */
  pointer: () => { x: number; y: number } | null
  movePointer: (x: number, y: number) => void
  pressPointer: (x: number, y: number, button: 'left' | 'right') => void
  touch: (key: TouchKey, pressed: boolean) => void
}

function panelShortcut(e: KeyboardEvent): PanelShortcut | null {
  if (e.key === '?' || e.code === 'F1') return 'help'
  if (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'Tab') return 'bag'
  if (e.code === 'KeyC' || e.code === 'KeyZ') return 'craft'
  if (e.code === 'KeyQ') return 'quests'
  return null
}

function isTyping(e: KeyboardEvent): boolean {
  const tag = (e.target as HTMLElement | null)?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA'
}

export function useGameControls(
  startedRef: RefObject<boolean>,
  panelOpenRef: RefObject<boolean>,
  handlers: ControlHandlers,
): GameControls {
  const [pressedKeys, setPressedKeys] = useState<PressedInputs>(EMPTY_PRESSED)
  const held = useRef({ ...NOTHING_HELD })
  const tapped = useRef({ action: false, interact: false })
  const mouseHeld = useRef(false)
  const mouseAt = useRef<{ x: number; y: number } | null>(null)
  const mouseAiming = useRef(false)
  const handlersRef = useRef(handlers)
  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    const show = (code: string, down: boolean) => {
      const key = SHOWN_KEYS[code]
      if (key) setPressedKeys((prev) => (prev[key] === down ? prev : { ...prev, [key]: down }))
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!startedRef.current || isTyping(e)) return
      show(e.code, true)
      if (e.code === 'Escape') {
        handlersRef.current.onClosePanel()
        return
      }
      const panel = panelShortcut(e)
      if (panel) {
        if (panel !== 'quests') e.preventDefault()
        handlersRef.current.onTogglePanel(panel)
        return
      }
      if (e.key >= '1' && e.key <= '9') {
        handlersRef.current.onSelectHotbar(Number(e.key) - 1)
        return
      }
      if (panelOpenRef.current) return
      if (e.code === 'KeyE' || e.code === 'KeyX') tapped.current.interact = true
      const key = HELD_KEYS[e.code]
      if (!key) return
      held.current[key] = true
      if (key === 'action') {
        e.preventDefault()
        tapped.current.action = true
      } else if (key !== 'sprint' && !mouseHeld.current) {
        mouseAiming.current = false
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      const key = HELD_KEYS[e.code]
      if (key) held.current[key] = false
      show(e.code, false)
    }

    const onPointerUp = () => {
      mouseHeld.current = false
      setPressedKeys((prev) => (prev.lmb || prev.rmb ? { ...prev, lmb: false, rmb: false } : prev))
    }

    const onBlur = () => {
      held.current = { ...NOTHING_HELD }
      mouseHeld.current = false
      setPressedKeys(EMPTY_PRESSED)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [startedRef, panelOpenRef])

  const takeInput = useCallback((): InputState => {
    const { action, interact } = tapped.current
    tapped.current = { action: false, interact: false }
    return { ...held.current, action: held.current.action || action || mouseHeld.current, interact }
  }, [])

  const pointer = useCallback(() => (mouseAiming.current ? mouseAt.current : null), [])

  const movePointer = useCallback((x: number, y: number) => {
    const last = mouseAt.current
    if (last && Math.hypot(x - last.x, y - last.y) <= 2) return
    mouseAt.current = { x, y }
    mouseAiming.current = true
  }, [])

  const pressPointer = useCallback((x: number, y: number, button: 'left' | 'right') => {
    mouseAt.current = { x, y }
    mouseAiming.current = true
    if (button === 'left') mouseHeld.current = true
    const key = button === 'left' ? 'lmb' : 'rmb'
    setPressedKeys((prev) => ({ ...prev, [key]: true }))
  }, [])

  const touch = useCallback((key: TouchKey, pressed: boolean) => {
    if (key === 'interact') tapped.current.interact ||= pressed
    else held.current[key] = pressed
  }, [])

  return { pressedKeys, takeInput, pointer, movePointer, pressPointer, touch }
}
