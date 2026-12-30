import {
  useEffect,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Check, X } from 'lucide-react'

export function FbButton(props: {
  variant?: 'primary' | 'secondary' | 'danger' | 'quiet'
  size?: 'sm' | 'md' | 'lg'
  iconOnly?: boolean
  disabled?: boolean
  type?: 'button' | 'submit'
  title?: string
  ariaLabel?: string
  style?: CSSProperties
  onClick?: () => void
  children: ReactNode
}) {
  const variant = props.variant ?? 'secondary'
  const size = props.size ?? 'md'
  return (
    <button
      type={props.type ?? 'button'}
      className={`fb-btn ${variant} ${size !== 'md' ? size : ''} ${props.iconOnly ? 'icon-only' : ''}`}
      disabled={props.disabled}
      title={props.title}
      aria-label={props.ariaLabel ?? props.title}
      style={props.style}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

export function FbSegmented<T extends string>(props: {
  options: ReadonlyArray<{ id: T; label: string; icon?: ReactNode; disabled?: boolean }>
  value: T
  onChange: (value: T) => void
  fullWidth?: boolean
  style?: CSSProperties
}) {
  return (
    <div
      role="tablist"
      className="fb-segmented"
      style={{
        display: props.fullWidth ? 'flex' : 'inline-flex',
        width: props.fullWidth ? '100%' : undefined,
        ...props.style,
      }}
    >
      {props.options.map((opt) => {
        const selected = opt.id === props.value
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={opt.disabled}
            className="fb-segmented-btn"
            style={{
              flex: props.fullWidth ? 1 : undefined,
              opacity: opt.disabled ? 0.45 : 1,
            }}
            onClick={() => props.onChange(opt.id)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function FbSwitch(props: {
  checked: boolean
  onChange: (checked: boolean) => void
  ariaLabel: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.ariaLabel}
      className="fb-switch"
      onClick={() => props.onChange(!props.checked)}
    >
      {props.checked ? 'ON' : 'OFF'}
    </button>
  )
}

export function FbCheck(props: { checked: boolean }) {
  return (
    <span className={`fb-check ${props.checked ? 'checked' : ''}`} aria-hidden="true">
      {props.checked && <Check size={12} strokeWidth={3} />}
    </span>
  )
}

export function FbScrollFade(props: {
  children: ReactNode
  style?: CSSProperties
  contentStyle?: CSSProperties
}) {
  return (
    <div className="fb-scroll-frame" style={props.style}>
      <div className="fb-scroll-area" style={props.contentStyle}>
        {props.children}
      </div>
    </div>
  )
}

export function FbModal(props: {
  title: string
  subtitle?: string
  width?: number
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props.onClose])

  return (
    <div className="fb-scrim" onClick={props.onClose} role="dialog" aria-modal="true">
      <div
        className="fb-dialog"
        style={{
          width: `min(${props.width ?? 520}px, 94vw)`,
          maxHeight: '82vh',
          padding: '16px 18px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingBottom: 8,
            borderBottom: '2px solid var(--divider)',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 'var(--font-size-title)',
                fontWeight: 700,
                color: 'var(--text)',
                lineHeight: 1.2,
              }}
            >
              {props.title}
            </div>
            {props.subtitle && (
              <div
                style={{
                  fontSize: 'var(--font-size-label)',
                  color: 'var(--muted)',
                  marginTop: 2,
                }}
              >
                {props.subtitle}
              </div>
            )}
          </div>
          <FbButton variant="quiet" size="sm" iconOnly onClick={props.onClose} title="Close">
            <X size={15} />
          </FbButton>
        </div>

        {props.children}
      </div>
    </div>
  )
}
