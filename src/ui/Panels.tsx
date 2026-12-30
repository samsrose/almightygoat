import { useState } from 'react'
import { TRADER_OFFERS } from '../game/bots'
import type { GameEngine } from '../game/engine'
import { getItemDef } from '../game/items'
import {
  canCraft,
  countItem,
  getRecipesForStation,
  type CraftingRecipe,
} from '../game/recipes'
import type { GameRenderer } from '../game/renderer'
import { formatPlaneLabel, type FurnitureEntity, type StationType } from '../game/types'
import type { ActivePanel } from './Hud'
import { ItemTooltip, itemHoverHandlers, type ItemHover } from './ItemTooltip'
import { Leaderboards } from './Leaderboards'
import {
  FbButton,
  FbCheck,
  FbModal,
  FbScrollFade,
  FbSegmented,
} from './primitives'

const STATION_TABS: ReadonlyArray<{ id: StationType; label: string }> = [
  { id: 'hand', label: 'Hand' },
  { id: 'workbench', label: 'Workbench' },
  { id: 'furnace', label: 'Furnace' },
  { id: 'anvil', label: 'Anvil' },
  { id: 'oven', label: 'Oven' },
  { id: 'enchanter', label: 'Enchanter' },
  { id: 'loom', label: 'Loom' },
]

function recipeMatchesQuery(recipe: CraftingRecipe, query: string): boolean {
  if (!query) return true
  if (getItemDef(recipe.outputId).name.toLowerCase().includes(query)) return true
  return recipe.ingredients.some((ing) => getItemDef(ing.id).name.toLowerCase().includes(query))
}

function CraftingPanel(props: {
  engine: GameEngine
  renderer: GameRenderer
  station: StationType
  availableStations: Set<StationType>
  onSelectStation: (s: StationType) => void
  onCraft: (recipeId: string) => void
}) {
  const { engine, renderer } = props
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [recipeHover, setRecipeHover] = useState<ItemHover | null>(null)
  const needle = query.trim().toLowerCase()
  const recipes = getRecipesForStation(props.station).filter((recipe) => recipeMatchesQuery(recipe, needle))
  const selected = recipes.find((recipe) => recipe.id === selectedId) ?? recipes[0] ?? null
  const stationReady = props.availableStations.has(props.station)
  const creative = engine.mode === 'creative'
  const selectedIcon = selected ? renderer.getItemIconDataUrl(selected.outputId) : ''

  return (
    <>
      <input
        className="fb-input"
        type="search"
        value={query}
        placeholder="Search recipes"
        aria-label="Search crafting recipes"
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: '100%' }}
      />
      <div className="fb-hscroll">
        <FbSegmented
          options={STATION_TABS.map((t) => ({
            id: t.id,
            label: t.label,
          }))}
          value={props.station}
          onChange={props.onSelectStation}
        />
      </div>

      {!props.availableStations.has(props.station) && (
        <div style={{ fontSize: 'var(--font-size-ui)', color: 'var(--muted)' }}>
          Stand near a {props.station} to craft these recipes
        </div>
      )}

      <FbScrollFade style={{ maxHeight: '42vh' }}>
        {recipes.length === 0 ? (
          <div style={{ fontSize: 'var(--font-size-body)', color: 'var(--faint)', padding: '12px 0' }}>
            No recipes match that search.
          </div>
        ) : (
          <div
            className="mc-craft-grid"
            role="listbox"
            aria-label="Crafting recipes"
          >
            {recipes.map((rec) => {
              const outDef = getItemDef(rec.outputId)
              const icon = renderer.getItemIconDataUrl(rec.outputId)
              const ready = stationReady && canCraft(engine.player.inventory, rec, creative)
              const selectedRecipe = selected?.id === rec.id
              const hoverItem = { id: rec.outputId, count: rec.outputCount }
              const extraLines = rec.ingredients.map((ing) => {
                const have = countItem(engine.player.inventory, ing.id)
                return `${getItemDef(ing.id).name} ${have}/${ing.count}`
              })
              const showHover = (target: HTMLElement) =>
                setRecipeHover({ item: hoverItem, rect: target.getBoundingClientRect(), extraLines })
              return (
                <button
                  key={rec.id}
                  type="button"
                  role="option"
                  aria-selected={selectedRecipe}
                  className={`mc-slot ${selectedRecipe ? 'selected' : ''} ${ready ? '' : 'locked'}`}
                  aria-label={
                    rec.outputCount > 1 ? `${outDef.name} ×${rec.outputCount}` : outDef.name
                  }
                  onMouseEnter={(event) => showHover(event.currentTarget)}
                  onMouseLeave={() => setRecipeHover(null)}
                  onFocus={(event) => showHover(event.currentTarget)}
                  onBlur={() => setRecipeHover(null)}
                  onClick={() => setSelectedId(rec.id)}
                >
                  {icon && (
                    <img
                      src={icon}
                      width={26}
                      height={26}
                      alt=""
                      style={{ imageRendering: 'pixelated' }}
                    />
                  )}
                  {rec.outputCount > 1 && (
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
                      }}
                    >
                      {rec.outputCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </FbScrollFade>

      {selected && (
        <div className="fb-row mc-craft-detail">
          {selectedIcon ? (
            <img
              src={selectedIcon}
              width={28}
              height={28}
              alt=""
              style={{ imageRendering: 'pixelated', flexShrink: 0 }}
            />
          ) : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--font-size-body)', fontWeight: 500 }}>
              {getItemDef(selected.outputId).name}
              {selected.outputCount > 1 && (
                <span className="fb-mono" style={{ color: 'var(--muted)', marginLeft: 6 }}>
                  ×{selected.outputCount}
                </span>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                fontSize: 'var(--font-size-label)',
                color: 'var(--muted)',
              }}
            >
              {selected.ingredients.map((ing) => {
                const have = countItem(engine.player.inventory, ing.id)
                const enough = have >= ing.count || creative
                return (
                  <span
                    key={ing.id}
                    style={{ color: enough ? 'var(--brand-ink)' : 'var(--muted)' }}
                  >
                    {getItemDef(ing.id).name}{' '}
                    <span className="fb-mono">
                      {have}/{ing.count}
                    </span>
                  </span>
                )
              })}
            </div>
          </div>
          {stationReady && canCraft(engine.player.inventory, selected, creative) ? (
            <FbButton variant="primary" size="sm" onClick={() => props.onCraft(selected.id)}>
              Craft
            </FbButton>
          ) : (
            <span
              style={{
                fontSize: 'var(--font-size-label)',
                color: 'var(--faint)',
                paddingRight: 4,
              }}
            >
              Locked
            </span>
          )}
        </div>
      )}
      <ItemTooltip hover={recipeHover} />
    </>
  )
}

export function GamePanels(props: {
  panel: ActivePanel
  engine: GameEngine
  renderer: GameRenderer
  station: StationType
  activeChest: FurnitureEntity | null
  tickVersion: number
  boardsKey: string
  onSelectStation: (s: StationType) => void
  onCraft: (recipeId: string) => void
  onTrade: (offerId: string) => void
  onEquipOrUse: (invIndex: number) => void
  onMoveChestItem: (itemId: string, direction: 'take' | 'put') => void
  onClose: () => void
}) {
  const { engine, renderer, panel } = props
  const [itemHover, setItemHover] = useState<ItemHover | null>(null)

  if (!panel) return null

  const availableStations = new Set<StationType>(['hand'])
  if (engine.mode === 'creative') {
    for (const s of STATION_TABS) availableStations.add(s.id)
  } else {
    for (const f of engine.world.furniture) {
      if (f.plane !== engine.player.plane) continue
      const d = Math.hypot(f.tx * 16 + 8 - engine.player.x, f.ty * 16 + 8 - engine.player.y)
      if (
        d <= 68 &&
        (f.type === 'workbench' ||
          f.type === 'furnace' ||
          f.type === 'oven' ||
          f.type === 'anvil' ||
          f.type === 'enchanter' ||
          f.type === 'loom')
      ) {
        availableStations.add(f.type)
      }
    }
    availableStations.add(props.station)
  }

  const titleByPanel: Record<Exclude<ActivePanel, null>, string> = {
    bag: 'Backpack',
    craft: 'Crafting',
    chest: 'Chest',
    trader: 'Wandering trader',
    roster: 'Online',
    quests: 'Quests',
    leaderboard: 'Leaderboard',
    help: 'How to play',
  }

  const subtitleByPanel: Partial<Record<Exclude<ActivePanel, null>, string>> = {
    trader: 'oak_tessa',
    roster: `${engine.getOnlineRoster().filter((r) => r.kind !== 'bot').length} online`,
    quests: 'Eight chapters, from first shelter to the Dire Great Wolf',
  }

  return (
    <FbModal
      title={titleByPanel[panel]}
      subtitle={subtitleByPanel[panel]}
      width={panel === 'craft' || panel === 'chest' ? 560 : 500}
      onClose={props.onClose}
    >
      {/* BACKPACK: the whole inventory; the first row is the hotbar */}
      {panel === 'bag' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
            Click a slot to equip, eat, or move into your hotbar
          </div>
          <FbScrollFade style={{ maxHeight: '54vh' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(9, 1fr)',
                gap: 4,
                padding: 4,
                background: 'var(--mc-panel-inner)',
                border: '2px solid var(--mc-slot-lo)',
              }}
            >
              {Array.from({ length: Math.max(27, Math.ceil(engine.player.inventory.length / 9) * 9) }, (_, idx) => {
                const item = engine.player.inventory[idx]
                const def = item ? getItemDef(item.id) : null
                const icon = item ? renderer.getItemIconDataUrl(item.id) : ''
                const isEquipped = item && idx === engine.player.hotbarIndex
                const durRatio =
                  item?.durability !== undefined && item.maxDurability
                    ? item.durability / item.maxDurability
                    : null
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`mc-slot ${isEquipped ? 'selected' : ''}`}
                    style={{ aspectRatio: '1 / 1', minHeight: 44 }}
                    disabled={!item}
                    aria-label={def ? def.name : 'Empty slot'}
                    {...itemHoverHandlers(item, setItemHover)}
                    onClick={() => {
                      if (item) props.onEquipOrUse(idx)
                    }}
                  >
                    {idx < 9 && (
                      <span
                        className="fb-mono"
                        style={{
                          position: 'absolute',
                          top: 2,
                          left: 4,
                          fontSize: 9,
                          color: 'rgba(255,255,255,0.6)',
                          textShadow: '1px 1px 0 #000',
                        }}
                      >
                        {idx + 1}
                      </span>
                    )}
                    {icon && (
                      <img
                        src={icon}
                        width={26}
                        height={26}
                        alt={def?.name ?? ''}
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
                          background: '#141414',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${Math.round(durRatio * 100)}%`,
                            background: durRatio > 0.5 ? '#58d63e' : durRatio > 0.25 ? '#f2c12e' : '#e03c28',
                          }}
                        />
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </FbScrollFade>
        </div>
      )}

      {/* CRAFTING */}
      {panel === 'craft' && (
        <CraftingPanel
          engine={engine}
          renderer={renderer}
          station={props.station}
          availableStations={availableStations}
          onSelectStation={props.onSelectStation}
          onCraft={props.onCraft}
        />
      )}

      {/* CHEST */}
      {panel === 'chest' && props.activeChest && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 14,
            minHeight: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0 }}>
            <div style={{ fontSize: 'var(--font-size-ui)', fontWeight: 500, color: 'var(--muted)' }}>
              Chest
            </div>
            <FbScrollFade style={{ maxHeight: '46vh' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
                {(props.activeChest.chestItems ?? []).length === 0 ? (
                  <div style={{ fontSize: 'var(--font-size-body)', color: 'var(--faint)', padding: '12px 0' }}>
                    Empty
                  </div>
                ) : (
                  (props.activeChest.chestItems ?? []).map((it, idx) => (
                    <button
                      key={`${it.id}_${idx}`}
                      type="button"
                      className="fb-row interactive"
                      style={{ justifyContent: 'space-between' }}
                      onClick={() => {
                        props.onMoveChestItem(it.id, 'take')
                      }}
                    >
                      <span style={{ fontSize: 'var(--font-size-ui)', fontWeight: 500 }}>
                        {getItemDef(it.id).name}
                      </span>
                      <span className="fb-mono" style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
                        ×{it.count}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </FbScrollFade>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0 }}>
            <div style={{ fontSize: 'var(--font-size-ui)', fontWeight: 500, color: 'var(--muted)' }}>
              Backpack
            </div>
            <FbScrollFade style={{ maxHeight: '46vh' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
                {engine.player.inventory.map((it, idx) => (
                  <button
                    key={`${it.id}_${idx}`}
                    type="button"
                    className="fb-row interactive"
                    style={{ justifyContent: 'space-between' }}
                    onClick={() => {
                      props.onMoveChestItem(it.id, 'put')
                    }}
                  >
                    <span style={{ fontSize: 'var(--font-size-ui)', fontWeight: 500 }}>
                      {getItemDef(it.id).name}
                    </span>
                    <span className="fb-mono" style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
                      ×{it.count}
                    </span>
                  </button>
                ))}
              </div>
            </FbScrollFade>
          </div>
        </div>
      )}

      {/* WANDERING TRADER */}
      {panel === 'trader' && (
        <FbScrollFade style={{ maxHeight: '54vh' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
            {TRADER_OFFERS.map((offer) => {
              const have = countItem(engine.player.inventory, offer.costItem)
              const ok = engine.mode === 'creative' || have >= offer.costCount
              return (
                <div key={offer.id} className="fb-row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 'var(--font-size-body)', fontWeight: 500 }}>
                      {offer.giveCount} {getItemDef(offer.giveItem).name}
                    </div>
                    <div style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
                      {offer.costCount} {getItemDef(offer.costItem).name}{' '}
                      <span className="fb-mono">({have} owned)</span>
                    </div>
                  </div>
                  {ok ? (
                    <FbButton
                      variant="primary"
                      size="sm"
                      onClick={() => props.onTrade(offer.id)}
                    >
                      Trade
                    </FbButton>
                  ) : (
                    <span style={{ fontSize: 'var(--font-size-label)', color: 'var(--faint)' }}>
                      Need {offer.costCount - have}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </FbScrollFade>
      )}

      {/* ONLINE ROSTER */}
      {panel === 'roster' && (
        <FbScrollFade style={{ maxHeight: '56vh' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
            {engine.getOnlineRoster().map((r) => (
              <div
                key={r.id}
                className={`fb-row ${r.kind === 'self' ? 'selected' : ''}`}
                style={{ justifyContent: 'space-between' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span
                    className="fb-dot"
                    style={{ width: 6, height: 6, background: 'var(--brand)', flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 'var(--font-size-body)', fontWeight: 500 }}>
                    {r.name}
                  </span>
                  {r.kind === 'bot' && (
                    <span style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
                      {r.role ? `AI · ${r.role}` : 'AI'}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="fb-badge muted">{formatPlaneLabel(r.plane)}</span>
                  {r.kind !== 'bot' && (
                    <span
                      className="fb-mono"
                      style={{
                        fontSize: 'var(--font-size-ui)',
                        fontWeight: 500,
                        color: 'var(--muted)',
                        minWidth: 28,
                        textAlign: 'right',
                      }}
                    >
                      Lv {r.level ?? 1}
                    </span>
                  )}
                  <span
                    className="fb-mono"
                    style={{
                      fontSize: 'var(--font-size-ui)',
                      fontWeight: 500,
                      minWidth: 46,
                      textAlign: 'right',
                    }}
                  >
                    {r.score}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </FbScrollFade>
      )}

      {/* CAMPAIGN QUESTS */}
      {panel === 'quests' && (
        <FbScrollFade style={{ maxHeight: '58vh' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
            {engine.quests.map((q) => (
              <div
                key={q.id}
                className={`fb-row ${q.completed ? 'selected' : ''}`}
                style={{ alignItems: 'flex-start' }}
              >
                <div style={{ paddingTop: 2 }}>
                  <FbCheck checked={q.completed} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span style={{ fontSize: 'var(--font-size-body)', fontWeight: 500 }}>
                      {q.title}
                    </span>
                    <span className="fb-mono" style={{ fontSize: 'var(--font-size-label)', color: 'var(--muted)' }}>
                      {q.progress}/{q.target}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 'var(--font-size-ui)',
                      color: 'var(--muted)',
                      marginTop: 2,
                    }}
                  >
                    {q.objective}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </FbScrollFade>
      )}

      {/* LEADERBOARD */}
      {panel === 'leaderboard' && (
        <Leaderboards refreshKey={props.boardsKey} showHeading={false} />
      )}
      <ItemTooltip hover={panel === 'bag' ? itemHover : null} />
    </FbModal>
  )
}
