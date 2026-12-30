import { useState } from 'react'
import { ThumbsDown, ThumbsUp, X } from 'lucide-react'
import type { FeedbackReport } from '../sdk/player-account'
import { FbButton } from './primitives'

const TAGS = [
  { id: 'love_ladders', label: 'Ladders' },
  { id: 'too_hard', label: 'Too hard' },
  { id: 'too_easy', label: 'Too easy' },
  { id: 'crafting_help', label: 'Crafting' },
  { id: 'lag', label: 'Lag' },
]

export function FeedbackModal(props: {
  title: string
  subtitle: string
  context: string
  onSubmit: (report: FeedbackReport) => void
  onClose: () => void
}) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)

  const toggleTag = (id: string) => {
    setTags((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleSend = () => {
    if (!vote) return
    props.onSubmit({
      context: props.context,
      vote,
      tags,
      note: note.trim() || undefined,
    })
    setSent(true)
    setTimeout(props.onClose, 900)
  }

  return (
    <div
      className="fb-dialog"
      style={{
        position: 'fixed',
        right: 12,
        bottom: 76,
        zIndex: 45,
        width: 300,
        padding: '14px 16px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 8,
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--font-size-body)', fontWeight: 600 }}>
            {props.title}
          </div>
          <div style={{ fontSize: 'var(--font-size-ui)', color: 'var(--muted)' }}>
            {props.subtitle}
          </div>
        </div>
        <FbButton variant="quiet" size="sm" iconOnly onClick={props.onClose} title="Close">
          <X size={15} />
        </FbButton>
      </div>

      {sent ? (
        <div
          style={{
            padding: '4px 0',
            color: 'var(--brand-ink)',
            fontSize: 'var(--font-size-ui)',
            fontWeight: 500,
          }}
        >
          Feedback saved
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8 }}>
            <FbButton
              variant={vote === 'up' ? 'primary' : 'secondary'}
              size="sm"
              style={{ flex: 1 }}
              onClick={() => setVote('up')}
            >
              <ThumbsUp size={13} />
              <span>Great</span>
            </FbButton>
            <FbButton
              variant={vote === 'down' ? 'danger' : 'secondary'}
              size="sm"
              style={{ flex: 1 }}
              onClick={() => setVote('down')}
            >
              <ThumbsDown size={13} />
              <span>Rough</span>
            </FbButton>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {TAGS.map((t) => {
              const active = tags.includes(t.id)
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`fb-badge ${active ? 'accent' : ''}`}
                  style={{ border: 0, cursor: 'var(--cursor-hand)', fontFamily: 'inherit' }}
                  onClick={() => toggleTag(t.id)}
                >
                  {t.label}
                </button>
              )
            })}
          </div>

          <input
            className="fb-input sm"
            style={{ width: '100%' }}
            placeholder="Optional note"
            aria-label="Optional note"
            maxLength={180}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          {/* DESIGN.md §7: The heavier element goes last; show Send only when ready */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            {vote && (
              <FbButton variant="primary" size="sm" onClick={handleSend}>
                Send
              </FbButton>
            )}
          </div>
        </>
      )}
    </div>
  )
}
