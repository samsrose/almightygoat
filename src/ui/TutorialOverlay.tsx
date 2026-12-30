import { Check, Compass, RotateCcw } from 'lucide-react'
import type { GameEngine } from '../game/engine'
import { countItem } from '../game/recipes'
import { FbButton } from './primitives'

export interface PressedInputs {
  w: boolean
  a: boolean
  s: boolean
  d: boolean
  shift: boolean
  space: boolean
  e: boolean
  c: boolean
  lmb: boolean
  rmb: boolean
}

export const EMPTY_PRESSED: PressedInputs = {
  w: false,
  a: false,
  s: false,
  d: false,
  shift: false,
  space: false,
  e: false,
  c: false,
  lmb: false,
  rmb: false,
}

export interface TutorialQuickAction {
  kind: 'equip' | 'craft'
  itemId?: string
  label: string
}

export interface TutorialStepDef {
  id: 'chop_wood' | 'craft_planks' | 'place_blocks' | 'mine_stone' | 'smelt_iron' | 'climb_roof'
  title: string
  why: string
  /** What to do right now; `touch` swaps mouse and key words for the on-screen buttons. */
  hint: (engine: GameEngine, touch: boolean) => string
  mouseAction: 'lmb' | 'rmb' | 'aim'
  mouseLabel: string
  highlightKeys: Array<'wasd' | 'space' | 'c' | 'e'>
  isDone: (engine: GameEngine) => boolean
  statusText: (engine: GameEngine) => string
  progress01: (engine: GameEngine) => number
  quickAction?: (engine: GameEngine) => TutorialQuickAction | null
}

/** Where an item sits: the hotbar (first 9 slots), the Bag, or nowhere. */
function itemPlace(engine: GameEngine, itemId: string): 'hotbar' | 'bag' | null {
  const idx = engine.player.inventory.findIndex((it) => it.id === itemId && it.count > 0)
  if (idx < 0) return null
  return idx < 9 ? 'hotbar' : 'bag'
}

export const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'chop_wood',
    title: 'Chop 3 Wood from Oak Trees',
    why: 'Wood crafts planks, tools, workbenches, and ladders.',
    hint: (_eng, touch) =>
      touch
        ? 'Walk to the marked tree and hold Act'
        : 'Walk to the marked tree and hold Left-click (or Space)',
    mouseAction: 'lmb',
    mouseLabel: 'Hold Left-click',
    highlightKeys: ['wasd', 'space'],
    isDone: (eng) =>
      countItem(eng.player.inventory, 'wood') >= 3 ||
      eng.telemetry.itemsCrafted >= 1 ||
      eng.telemetry.tilesPlaced >= 1,
    statusText: (eng) => `${Math.min(3, countItem(eng.player.inventory, 'wood'))} / 3 Wood`,
    progress01: (eng) => Math.min(1, countItem(eng.player.inventory, 'wood') / 3),
  },
  {
    id: 'craft_planks',
    title: 'Craft Wood Floor Planks',
    why: 'Raw wood turns into planks for floors, walls, and bridges.',
    hint: (_eng, touch) =>
      touch
        ? 'Tap Craft (top right) and make Wood Floor'
        : 'Press C (or use the Workbench east of spawn) and craft Wood Floor',
    mouseAction: 'rmb',
    mouseLabel: 'Click Workbench',
    highlightKeys: ['c', 'e'],
    isDone: (eng) =>
      countItem(eng.player.inventory, 'wood_floor_item') >= 1 || eng.telemetry.tilesPlaced >= 1,
    statusText: (eng) =>
      countItem(eng.player.inventory, 'wood_floor_item') >= 1 ? 'Planks ready' : 'Craft 1 recipe',
    progress01: (eng) =>
      countItem(eng.player.inventory, 'wood_floor_item') >= 1 || eng.telemetry.tilesPlaced >= 1 ? 1 : 0,
    quickAction: () => ({ kind: 'craft', label: 'Open Crafting [C]' }),
  },
  {
    id: 'place_blocks',
    title: 'Place 3 Wood Floor Blocks',
    why: 'Crafted blocks build shelters and walkways on open grass.',
    hint: (_eng, touch) =>
      touch
        ? 'Pick Wood Floor in your hotbar, face open grass and tap Act'
        : 'Select Wood Floor in your hotbar, then Right-click open grass',
    mouseAction: 'rmb',
    mouseLabel: 'Right-click Grass',
    highlightKeys: ['wasd'],
    isDone: (eng) => eng.telemetry.tilesPlaced >= 3,
    statusText: (eng) => `${Math.min(3, eng.telemetry.tilesPlaced)} / 3 Placed`,
    progress01: (eng) => Math.min(1, eng.telemetry.tilesPlaced / 3),
    quickAction: (eng) =>
      eng.getEquippedItem(eng.player)?.id !== 'wood_floor_item' &&
      countItem(eng.player.inventory, 'wood_floor_item') > 0
        ? { kind: 'equip', itemId: 'wood_floor_item', label: 'Equip Wood Floor' }
        : null,
  },
  {
    id: 'mine_stone',
    title: 'Mine Stone & Craft a Rock Pickaxe',
    why: 'Wood tools cannot mine Iron Ore. Rock tools can.',
    hint: (eng, touch) => {
      const stone = countItem(eng.player.inventory, 'stone')
      const wood = countItem(eng.player.inventory, 'wood')
      if (stone >= 8 && wood >= 5) {
        return touch
          ? 'Stand at the Workbench, tap Use and craft a Rock Pickaxe'
          : 'Use the Workbench (E) and craft a Rock Pickaxe'
      }
      if (stone >= 8) return 'Chop 5 more Wood for the handle'
      return touch
        ? 'Mine 8 Stone from the boulder south-west (hold Act)'
        : 'Mine 8 Stone from the boulder south-west (hold Left-click)'
    },
    mouseAction: 'lmb',
    mouseLabel: 'Hold Left-click',
    highlightKeys: ['wasd', 'e'],
    isDone: (eng) =>
      countItem(eng.player.inventory, 'rock_pickaxe') >= 1 ||
      countItem(eng.player.inventory, 'iron_pickaxe') >= 1 ||
      countItem(eng.player.inventory, 'iron_bar') >= 1,
    statusText: (eng) => {
      const stone = Math.min(8, countItem(eng.player.inventory, 'stone'))
      const wood = Math.min(5, countItem(eng.player.inventory, 'wood'))
      if (stone >= 8 && wood >= 5) return 'Craft at the Workbench'
      return wood < 5 ? `Stone ${stone}/8 · Wood ${wood}/5` : `Stone ${stone}/8`
    },
    progress01: (eng) =>
      countItem(eng.player.inventory, 'rock_pickaxe') >= 1
        ? 1
        : Math.min(0.85, countItem(eng.player.inventory, 'stone') / 8),
    quickAction: (eng) =>
      countItem(eng.player.inventory, 'stone') < 8 &&
      eng.getEquippedItem(eng.player)?.id !== 'wood_pickaxe' &&
      countItem(eng.player.inventory, 'wood_pickaxe') > 0
        ? { kind: 'equip', itemId: 'wood_pickaxe', label: 'Equip Pickaxe' }
        : null,
  },
  {
    id: 'smelt_iron',
    title: 'Mine Coal & Iron and Smelt a Bar',
    why: 'Iron bars make strong weapons, tools and armor.',
    hint: (eng, touch) => {
      const coal = countItem(eng.player.inventory, 'coal')
      const ore = countItem(eng.player.inventory, 'iron_ore')
      if (coal >= 2 && ore >= 3) {
        return eng.player.plane === 0
          ? 'Smelt an Iron Bar at the Furnace'
          : touch
            ? 'Climb the stairs back up (Use), then smelt at the Furnace'
            : 'Climb the stairs back up (E), then smelt at the Furnace'
      }
      if (eng.player.plane === 0) {
        return touch
          ? 'Take the cave stairs south-east (Use)'
          : 'Take the cave stairs south-east (E)'
      }
      return 'Mine 2 Coal and 3 Iron Ore with the Rock Pickaxe'
    },
    mouseAction: 'lmb',
    mouseLabel: 'Mine ore',
    highlightKeys: ['wasd', 'e'],
    isDone: (eng) => countItem(eng.player.inventory, 'iron_bar') >= 1,
    statusText: (eng) =>
      `Coal ${Math.min(2, countItem(eng.player.inventory, 'coal'))}/2 · Iron ${Math.min(3, countItem(eng.player.inventory, 'iron_ore'))}/3`,
    progress01: (eng) => {
      if (countItem(eng.player.inventory, 'iron_bar') >= 1) return 1
      const c = Math.min(2, countItem(eng.player.inventory, 'coal'))
      const i = Math.min(3, countItem(eng.player.inventory, 'iron_ore'))
      return (c + i) / 5
    },
    quickAction: (eng) =>
      eng.getEquippedItem(eng.player)?.id !== 'rock_pickaxe' &&
      countItem(eng.player.inventory, 'rock_pickaxe') > 0 &&
      eng.player.plane < 0
        ? { kind: 'equip', itemId: 'rock_pickaxe', label: 'Equip Rock Pickaxe' }
        : null,
  },
  {
    id: 'climb_roof',
    title: 'Place a Sky Ladder & Climb to Roof +1',
    why: 'Sky Ladders build a second-story deck above the ground.',
    hint: (eng, touch) => {
      if (eng.telemetry.laddersBuilt >= 1) {
        return touch
          ? 'Stand on your ladder and tap Use to climb'
          : 'Stand on your ladder and press E (or Right-click it) to climb'
      }
      const place = itemPlace(eng, 'ladder_item')
      if (place === 'bag') {
        return 'Your ladder went to the Bag because the hotbar is full. Equip it first'
      }
      if (place === 'hotbar') {
        const held = eng.getEquippedItem(eng.player)?.id === 'ladder_item'
        if (touch) return held ? 'Face open grass and tap Act' : 'Select the ladder, face open grass and tap Act'
        return held
          ? 'Right-click open grass to place the ladder'
          : 'Select the ladder, then Right-click open grass to place it'
      }
      const wood = countItem(eng.player.inventory, 'wood')
      if (wood < 8) return `Chop ${8 - wood} more Wood, then craft a Sky Ladder`
      return touch ? 'Tap Craft and make a Sky Ladder (8 Wood)' : 'Press C and craft a Sky Ladder (8 Wood)'
    },
    mouseAction: 'rmb',
    mouseLabel: 'Place / Climb',
    highlightKeys: ['c', 'e'],
    isDone: (eng) => eng.telemetry.highestPlaneReached >= 1,
    statusText: (eng) => {
      if (eng.telemetry.highestPlaneReached >= 1) return 'Reached Roof +1'
      if (eng.telemetry.laddersBuilt >= 1) return 'Ladder placed: climb it'
      const place = itemPlace(eng, 'ladder_item')
      if (place === 'bag') return 'Ladder is in your Bag'
      if (place === 'hotbar') return 'Ladder ready'
      return `Wood ${Math.min(8, countItem(eng.player.inventory, 'wood'))}/8`
    },
    progress01: (eng) =>
      eng.telemetry.highestPlaneReached >= 1
        ? 1
        : eng.telemetry.laddersBuilt >= 1
          ? 0.75
          : countItem(eng.player.inventory, 'ladder_item') >= 1
            ? 0.5
            : Math.min(0.4, (countItem(eng.player.inventory, 'wood') / 8) * 0.4),
    quickAction: (eng) => {
      if (eng.telemetry.laddersBuilt >= 1) return null
      if (itemPlace(eng, 'ladder_item')) {
        return eng.getEquippedItem(eng.player)?.id === 'ladder_item'
          ? null
          : { kind: 'equip', itemId: 'ladder_item', label: 'Equip Ladder' }
      }
      return { kind: 'craft', label: 'Craft Ladder [C]' }
    },
  },
]

export function getActiveTutorialStep(engine: GameEngine): {
  step: TutorialStepDef | null
  stepIndex: number
  completedCount: number
  allDone: boolean
} {
  let completedCount = 0
  let firstIncomplete: TutorialStepDef | null = null
  let firstIdx = TUTORIAL_STEPS.length
  for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
    const s = TUTORIAL_STEPS[i]
    if (s.isDone(engine)) {
      completedCount++
    } else if (!firstIncomplete) {
      firstIncomplete = s
      firstIdx = i
    }
  }
  return {
    step: firstIncomplete,
    stepIndex: firstIdx,
    completedCount,
    allDone: firstIncomplete === null,
  }
}

/** Outlined wireframe Mouse SVG showing Left/Right click pulses and aim motion (zero card background!) */
function OutlinedMouseGraphic(props: {
  highlight: 'lmb' | 'rmb' | 'aim' | 'both'
  lmbPressed?: boolean
  rmbPressed?: boolean
  label: string
}) {
  const showLmb = props.highlight === 'lmb' || props.highlight === 'both'
  const showRmb = props.highlight === 'rmb' || props.highlight === 'both'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <div
        style={{
          position: 'relative',
          width: 68,
          height: 52,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width="68"
          height="52"
          viewBox="0 0 68 52"
          fill="none"
          aria-hidden="true"
          style={{
            filter: 'drop-shadow(2px 2px 0 rgba(0, 0, 0, 0.92))',
            animation: 'mc-mouse-motion 2.2s ease-in-out infinite',
          }}
        >
          {/* Directional mouse-aim motion chevrons (left & right) */}
          <path d="M9 26 L4 26 M7 22 L3 26 L7 30" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="square" opacity="0.85" />
          <path d="M59 26 L64 26 M61 22 L65 26 L61 30" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="square" opacity="0.85" />

          {/* Left mouse button highlight fill */}
          <path
            d="M20 22 L20 14 C20 9 25 6 33 6 L33 22 Z"
            fill={props.lmbPressed ? '#ffe156' : showLmb ? 'rgba(255,225,86,0.55)' : 'rgba(0,0,0,0.22)'}
            style={showLmb && !props.lmbPressed ? { animation: 'mc-mouse-lmb-pulse 1.15s ease-in-out infinite' } : undefined}
          />
          {/* Right mouse button highlight fill */}
          <path
            d="M35 6 C43 6 48 9 48 14 L48 22 L35 22 Z"
            fill={props.rmbPressed ? '#e879f9' : showRmb ? 'rgba(232,121,249,0.55)' : 'rgba(0,0,0,0.22)'}
            style={showRmb && !props.rmbPressed ? { animation: 'mc-mouse-rmb-pulse 1.15s ease-in-out infinite' } : undefined}
          />
          {/* Lower mouse body subtle tint */}
          <path
            d="M20 22 L48 22 L48 33 C48 41 42 46 34 46 C26 46 20 41 20 33 Z"
            fill="rgba(0,0,0,0.18)"
          />
          {/* Crisp white mouse outline */}
          <rect x="20" y="6" width="28" height="40" rx="13" stroke="#ffffff" strokeWidth="2.2" />
          <line x1="20" y1="22" x2="48" y2="22" stroke="#ffffff" strokeWidth="2" />
          <line x1="34" y1="6" x2="34" y2="22" stroke="#ffffff" strokeWidth="2" />
          {/* Scroll wheel */}
          <rect x="32.5" y="10" width="3" height="7" fill="#ffffff" />

          {/* Click motion spark lines on active button */}
          {showLmb && (
            <>
              <line x1="15" y1="8" x2="11" y2="4" stroke="#ffe156" strokeWidth="2" />
              <line x1="21" y1="3" x2="19" y2="0" stroke="#ffe156" strokeWidth="2" />
            </>
          )}
          {showRmb && (
            <>
              <line x1="53" y1="8" x2="57" y2="4" stroke="#e879f9" strokeWidth="2" />
              <line x1="47" y1="3" x2="49" y2="0" stroke="#e879f9" strokeWidth="2" />
            </>
          )}
        </svg>
      </div>
      <span
        className="mc-outline-text"
        style={{
          fontSize: 11,
          fontWeight: 700,
          color: props.highlight === 'rmb' ? '#f0abfc' : '#ffe156',
          whiteSpace: 'nowrap',
        }}
      >
        {props.label}
      </span>
    </div>
  )
}

/** Outlined WASD key cluster (transparent key outlines that light up live when pressed!) */
function OutlinedWasdCluster(props: { pressed: PressedInputs; pulse?: boolean }) {
  const { pressed, pulse } = props
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
        <span className={`mc-key-outline ${pressed.w ? 'pressed' : pulse ? 'pulse' : ''}`}>W</span>
        <div style={{ display: 'flex', gap: 3 }}>
          <span className={`mc-key-outline ${pressed.a ? 'pressed' : pulse ? 'pulse' : ''}`}>A</span>
          <span className={`mc-key-outline ${pressed.s ? 'pressed' : pulse ? 'pulse' : ''}`}>S</span>
          <span className={`mc-key-outline ${pressed.d ? 'pressed' : pulse ? 'pulse' : ''}`}>D</span>
        </div>
      </div>
      <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
        Move / Swim
      </span>
    </div>
  )
}

/** The tutorial guide: a compact card at the side so the trees and rocks it points at stay visible. */
export function TutorialCard(props: {
  engine: GameEngine
  pressedKeys: PressedInputs
  objectiveAngleRad: number | null
  objectiveLabel: string | null
  isTouch: boolean
  onDismiss: () => void
  onEquipItemId: (itemId: string) => void
  onOpenCraft: () => void
  onStartOpenWorld: () => void
}) {
  const { step, stepIndex, completedCount, allDone } = getActiveTutorialStep(props.engine)
  const quick = step?.quickAction?.(props.engine) ?? null

  return (
    <div role="region" aria-label="Tutorial island guide" className="mb-tutorial-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 4 }} aria-hidden="true">
          {TUTORIAL_STEPS.map((s, idx) => {
            const done = s.isDone(props.engine)
            const active = !done && idx === stepIndex
            return (
              <span
                key={s.id}
                style={{
                  width: active ? 18 : 10,
                  height: 10,
                  borderRadius: 4,
                  border: '2px solid #1a0b2e',
                  background: done ? '#e879f9' : active ? '#ffe156' : 'rgba(255,255,255,0.3)',
                  transition: 'width 140ms ease',
                }}
              />
            )
          })}
        </div>
        <span className="fb-mono" style={{ fontSize: 11, color: '#e9d5ff' }}>
          {allDone
            ? `${TUTORIAL_STEPS.length}/${TUTORIAL_STEPS.length} done`
            : `Step ${completedCount + 1} of ${TUTORIAL_STEPS.length}`}
        </span>
        {!allDone && props.objectiveAngleRad !== null && props.objectiveLabel && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11.5,
              fontWeight: 800,
              color: '#ffe156',
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 14 14"
              aria-hidden="true"
              style={{ transform: `rotate(${(props.objectiveAngleRad * 180) / Math.PI}deg)` }}
            >
              <polygon points="13,7 3,2 5,7 3,12" fill="#ffe156" stroke="#1a0b2e" strokeWidth="1.2" />
            </svg>
            <span>{props.objectiveLabel}</span>
          </span>
        )}
      </div>

      <div className="mb-tut-title">{allDone ? 'Tutorial Island complete!' : step?.title}</div>

      {allDone ? (
        <>
          <div className="mb-tut-hint">
            You chopped wood, crafted planks, built, mined stone and iron, smelted a bar and climbed a
            Sky Ladder. Your open world is waiting.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <FbButton variant="primary" size="md" onClick={props.onStartOpenWorld}>
              <Compass size={15} />
              <span>Enter your open world</span>
            </FbButton>
          </div>
        </>
      ) : (
        step && (
          <>
            <span className="mb-tut-chip">{step.statusText(props.engine)}</span>
            <div className="mb-tut-hint">{step.hint(props.engine, props.isTouch)}</div>
            <div className="mb-tut-why">{step.why}</div>

            {!props.isTouch && (
              <div className="mb-tut-keys">
                <OutlinedWasdCluster pressed={props.pressedKeys} pulse={step.highlightKeys.includes('wasd')} />
                <OutlinedMouseGraphic
                  highlight={step.mouseAction}
                  lmbPressed={props.pressedKeys.lmb}
                  rmbPressed={props.pressedKeys.rmb}
                  label={step.mouseLabel}
                />
                {step.highlightKeys.includes('space') && (
                  <KeyWithLabel label="Chop / Hit" pressed={props.pressedKeys.space} wide>
                    SPACE
                  </KeyWithLabel>
                )}
                {step.highlightKeys.includes('c') && (
                  <KeyWithLabel label="Craft" pressed={props.pressedKeys.c}>
                    C
                  </KeyWithLabel>
                )}
                {step.highlightKeys.includes('e') && (
                  <KeyWithLabel label="Use / Climb" pressed={props.pressedKeys.e}>
                    E
                  </KeyWithLabel>
                )}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 2 }}>
              {quick && (
                <FbButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (quick.kind === 'craft') props.onOpenCraft()
                    else if (quick.itemId) props.onEquipItemId(quick.itemId)
                  }}
                >
                  {quick.label}
                </FbButton>
              )}
              <button type="button" onClick={props.onDismiss} className="mb-link-button" style={{ color: '#f0abfc' }}>
                Hide guide
              </button>
            </div>
          </>
        )
      )}
    </div>
  )
}

function KeyWithLabel(props: { label: string; pressed: boolean; wide?: boolean; children: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <span
        className={`mc-key-outline ${props.pressed ? 'pressed' : 'pulse'}`}
        style={props.wide ? { minWidth: 58 } : undefined}
      >
        {props.children}
      </span>
      <span className="mb-tut-key-label">{props.label}</span>
    </div>
  )
}

/** Frameless Center-Screen Visual Controls Overlay (NO card background — pure outlined keys & mouse motion!) */
export function HelpModal(props: {
  pressedKeys: PressedInputs
  onClose: () => void
  onStartTutorialIsland: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Controls and rules"
      onClick={props.onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 45,
        background: 'rgba(0, 0, 0, 0.42)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(660px, 96vw)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 18,
          background: 'transparent',
          border: 0,
        }}
      >
        <div className="mc-outline-text" style={{ fontSize: 24, fontWeight: 700, color: '#ffe156' }}>
          CONTROLS &amp; RULES
        </div>

        {/* Visual Outlined Keys + Mouse Motion Cluster (ZERO card background!) */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'center',
            gap: 28,
          }}
        >
          <OutlinedWasdCluster pressed={props.pressedKeys} />

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span
              className={`mc-key-outline ${props.pressedKeys.shift ? 'pressed' : ''}`}
              style={{ minWidth: 66 }}
            >
              SHIFT
            </span>
            <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
              Sprint / Fast Swim
            </span>
          </div>

          <OutlinedMouseGraphic
            highlight="both"
            lmbPressed={props.pressedKeys.lmb}
            rmbPressed={props.pressedKeys.rmb}
            label="Left: Break  |  Right: Place/Use"
          />

          <div style={{ display: 'flex', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <span className={`mc-key-outline ${props.pressedKeys.c ? 'pressed' : ''}`}>C</span>
              <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
                Craft
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <span className={`mc-key-outline ${props.pressedKeys.e ? 'pressed' : ''}`}>E</span>
              <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
                Use / Climb
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <span className="mc-key-outline">B</span>
              <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
                Inventory
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <span className="mc-key-outline">1-9</span>
              <span className="mc-outline-text" style={{ fontSize: 11, fontWeight: 700, color: '#ffffff' }}>
                Hotbar
              </span>
            </div>
          </div>
        </div>

        {/* Crisp Frameless Rules Text */}
        <div
          className="mc-outline-text"
          style={{
            maxWidth: 560,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 12,
            color: '#f4f4ec',
            lineHeight: 1.5,
          }}
        >
          <div>
            <strong style={{ color: '#ffe156' }}>Swimming &amp; Boats:</strong> Walk into any water to swim (hold Shift to stroke faster), or use a Boat for top speed.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Tool Progression:</strong> Wood mines Stone → Rock mines Coal &amp; Iron (Cave -1) → Iron mines Gold (Cave -2) → Gold mines Almighty (Depths -3) → Almighty Pickaxe breaks the Hard Rock sealing the Sky Arena.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Vertical Building:</strong> Place a Sky Ladder to build a Roof +1 deck above ground, then Right-click or press E to climb.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Experience:</strong> Hostile kills grant XP that grows with your level. Level 1 kills give 5 XP, level 2 gives 7, level 3 gives 10, and later levels keep rising.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Level Gates:</strong> Cave -1 needs level 1, Cave -2 needs level 2, and each deeper cave needs that cave's number. The sky needs level 5. Abyss -5 needs level 9.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Unstuck:</strong> The Unstuck button beside Help moves you two squares to the right. You can use it once every 10 minutes.
          </div>
          <div>
            <strong style={{ color: '#ffe156' }}>Hunger:</strong> When all five hunger icons are full, you recover 0.5 HP every second.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <FbButton
            variant="primary"
            size="md"
            onClick={() => {
              props.onStartTutorialIsland()
              props.onClose()
            }}
          >
            <RotateCcw size={14} />
            <span>Play Tutorial Island</span>
          </FbButton>
          <FbButton variant="secondary" size="md" onClick={props.onClose}>
            <Check size={14} />
            <span>Back to Game [Esc]</span>
          </FbButton>
        </div>
      </div>
    </div>
  )
}
