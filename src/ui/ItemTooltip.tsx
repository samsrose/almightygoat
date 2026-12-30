import { useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { getItemDef } from '../game/items'
import type { InventoryItem } from '../game/types'

export interface ItemHover {
  item: InventoryItem
  rect: DOMRect
  extraLines?: readonly string[]
}

export function itemHoverHandlers(
  item: InventoryItem | undefined,
  setHover: (next: ItemHover | null) => void,
) {
  if (!item) {
    return {
      onMouseLeave: () => setHover(null),
      onBlur: () => setHover(null),
    }
  }
  const show = (target: HTMLElement) => setHover({ item, rect: target.getBoundingClientRect() })
  return {
    onMouseEnter: (event: MouseEvent<HTMLElement>) => show(event.currentTarget),
    onMouseLeave: () => setHover(null),
    onFocus: (event: FocusEvent<HTMLElement>) => show(event.currentTarget),
    onBlur: () => setHover(null),
  }
}

function tooltipLines(item: InventoryItem): string[] {
  const def = getItemDef(item.id)
  const lines = [def.description]
  if (item.count > 1) lines.push(`Count: ${item.count}`)
  if (def.damage !== undefined) lines.push(`Damage: ${def.damage}`)
  if (def.minePower !== undefined && def.minePower > 1) lines.push(`Mining: ${def.minePower}`)
  if (item.durability !== undefined && item.maxDurability) {
    lines.push(`Durability: ${Math.round(item.durability)} / ${item.maxDurability}`)
  }
  if (def.armorDefense !== undefined) lines.push(`Defense: ${Math.round(def.armorDefense * 100)}%`)
  if (def.foodHeal !== undefined || def.foodHunger !== undefined) {
    const heal = def.foodHeal ?? 0
    const hunger = def.foodHunger ?? 0
    lines.push(`Food: +${heal} HP, +${hunger} hunger`)
  }
  return lines
}

function hoverLines(hover: ItemHover): string[] {
  const lines = tooltipLines(hover.item)
  if (hover.extraLines) lines.push(...hover.extraLines)
  return lines
}

export function ItemTooltip(props: { hover: ItemHover | null }) {
  const tipRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  useLayoutEffect(() => {
    if (!props.hover || !tipRef.current) return
    const tip = tipRef.current.getBoundingClientRect()
    const pad = 8
    let left = props.hover.rect.right + pad
    let top = props.hover.rect.top
    if (left + tip.width > window.innerWidth - pad) left = props.hover.rect.left - tip.width - pad
    if (left < pad) left = pad
    if (top + tip.height > window.innerHeight - pad) top = window.innerHeight - tip.height - pad
    if (top < pad) top = pad
    setPos({ left, top })
  }, [props.hover])

  if (!props.hover) return null
  const def = getItemDef(props.hover.item.id)
  return createPortal(
    <div
      ref={tipRef}
      className="mc-item-tooltip"
      role="tooltip"
      style={{ left: pos.left, top: pos.top }}
    >
      <div className="mc-item-tooltip-name">{def.name}</div>
      {hoverLines(props.hover).map((line, index) => (
        <div key={`${index}:${line}`} className="mc-item-tooltip-line">
          {line}
        </div>
      ))}
    </div>,
    document.body,
  )
}
