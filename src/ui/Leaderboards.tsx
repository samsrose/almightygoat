import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import { BOARDS, formatBoardValue, getBoard, LEADERBOARD_LIMIT, type BoardId } from '../game/leaderboards'
import { playerAccount } from '../sdk/player-account'
import { FbSegmented } from './primitives'

interface BoardEntry {
  rank: number
  handle: string
  displayName?: string
  score: number
  isYou: boolean
}

interface BoardData {
  entries: BoardEntry[]
  self: { rank: number; score: number } | null
}

// Last data seen per board, so switching tabs never flashes an empty list.
const boardCache = new Map<BoardId, BoardData>()

const TABS = BOARDS.map((b) => ({ id: b.id, label: b.label }))

/** The game's real leaderboards, one per thing it records, read from /api/leaderboard. */
export function Leaderboards(props: {
  /** Bump to refetch (a score was posted, or the player's session arrived). */
  refreshKey: string
  limit?: number
  showHeading?: boolean
}) {
  const [board, setBoard] = useState<BoardId>('global')
  const [data, setData] = useState<BoardData | null>(() => boardCache.get('global') ?? null)
  const [failed, setFailed] = useState(false)
  const limit = Math.max(1, Math.min(LEADERBOARD_LIMIT, props.limit ?? LEADERBOARD_LIMIT))

  useEffect(() => {
    let cancelled = false
    setData(boardCache.get(board) ?? null)
    setFailed(false)
    void fetch(`/api/leaderboard?board=${board}&limit=${limit}`, {
      headers: playerAccount.getAuthHeaders(),
    })
      .then((r) => (r.ok ? (r.json() as Promise<BoardData>) : Promise.reject(new Error(String(r.status)))))
      .then((next) => {
        if (cancelled) return
        const clean = { entries: next.entries ?? [], self: next.self ?? null }
        boardCache.set(board, clean)
        setData(clean)
      })
      .catch(() => {
        if (!cancelled && !boardCache.has(board)) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [board, limit, props.refreshKey])

  const def = getBoard(board)
  const ranked = (data?.entries ?? []).slice(0, LEADERBOARD_LIMIT)
  const youInList = ranked.some((e) => e.isYou)
  const showSelf = Boolean(data?.self && !youInList)
  const entries = showSelf && ranked.length >= LEADERBOARD_LIMIT
    ? ranked.slice(0, LEADERBOARD_LIMIT - 1)
    : ranked

  return (
    <section className="mb-board" aria-label="Leaderboards">
      {props.showHeading !== false && (
        <div className="mb-board-head">
          <Trophy size={16} aria-hidden="true" />
          <span>Leaderboards</span>
        </div>
      )}
      <FbSegmented options={TABS} value={board} onChange={setBoard} fullWidth />
      <div className="mb-board-ranks">{def.ranks}</div>
      <ol className="mb-board-list">
        {entries.map((e) => (
          <li key={`${e.rank}-${e.handle}`} className={`mb-board-row${e.isYou ? ' you' : ''}`}>
            <span className={`mb-rank r${e.rank}`}>{e.rank}</span>
            <span className="mb-board-name">
              {e.displayName || e.handle}
              {e.isYou && <span className="mb-you-tag">you</span>}
            </span>
            <span className="mb-board-value fb-mono">{formatBoardValue(board, e.score)}</span>
          </li>
        ))}
      </ol>
      {data && ranked.length === 0 && (
        <div className="mb-board-empty">No scores yet. Be the first on this board.</div>
      )}
      {!data && !failed && <div className="mb-board-empty">Loading…</div>}
      {!data && failed && <div className="mb-board-empty">Leaderboard unavailable right now.</div>}
      {showSelf && data?.self && (
        <div className="mb-board-row you mb-board-self">
          <span className="mb-rank">{data.self.rank}</span>
          <span className="mb-board-name">
            Your best<span className="mb-you-tag">you</span>
          </span>
          <span className="mb-board-value fb-mono">{formatBoardValue(board, data.self.score)}</span>
        </div>
      )}
    </section>
  )
}
