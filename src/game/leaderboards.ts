// The boards Adventures of the Almighty really records. Shared by the server (bounds) and the client (labels).

export type BoardId = 'global' | 'score_rush' | 'bosses' | 'depth' | 'days'

export interface BoardDef {
  id: BoardId
  /** Tab label on the home screen. */
  label: string
  /** One line under the tabs saying what the board ranks. */
  ranks: string
  /** Largest value the server accepts; anything above is refused. */
  max: number
}

/** Most names shown on a board. Extra rows make the Discord iframe scroll. */
export const LEADERBOARD_LIMIT = 10

export const BOARDS: readonly BoardDef[] = [
  { id: 'global', label: 'Score', ranks: 'Best score in a survival world', max: 2_000_000 },
  { id: 'score_rush', label: 'Rush', ranks: 'Best 10-minute Score Rush', max: 60_000 },
  { id: 'bosses', label: 'Bosses', ranks: 'Bosses defeated (of 4)', max: 4 },
  { id: 'depth', label: 'Depth', ranks: 'Deepest plane reached', max: 5 },
  { id: 'days', label: 'Days', ranks: 'Days survived in one world', max: 20_000 },
]

export const BOARD_IDS: readonly BoardId[] = BOARDS.map((b) => b.id)

export function isBoardId(value: unknown): value is BoardId {
  return typeof value === 'string' && (BOARD_IDS as readonly string[]).includes(value)
}

export function getBoard(id: BoardId): BoardDef {
  return BOARDS.find((b) => b.id === id) ?? BOARDS[0]
}

const DEPTH_NAMES = ['Surface', 'Cave -1', 'Cave -2', 'Depths -3', 'Dungeon -4', 'Abyss -5']

export function formatBoardValue(board: BoardId, value: number): string {
  if (board === 'depth') return DEPTH_NAMES[Math.max(0, Math.min(5, value))] ?? String(value)
  if (board === 'bosses') return `${value}/4`
  if (board === 'days') return value === 1 ? '1 day' : `${value.toLocaleString()} days`
  return value.toLocaleString()
}

/** Whole, in-range value for a board, or null when the server must refuse it. */
export function checkBoardValue(board: BoardId, raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) return null
  if (raw < 1 || raw > getBoard(board).max) return null
  return raw
}
