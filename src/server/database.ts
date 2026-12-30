// The game's SQLite database. Opening it creates any tables that are missing.

import { Database, type SQLQueryBindings } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS worlds (id TEXT PRIMARY KEY, seed INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT 'survival', revision INTEGER NOT NULL DEFAULT 0, players_online INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS world_chunks (world_id TEXT NOT NULL, plane INTEGER NOT NULL, chunk_x INTEGER NOT NULL, chunk_y INTEGER NOT NULL, patches TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (world_id, plane, chunk_x, chunk_y));
CREATE TABLE IF NOT EXISTS world_state (world_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scores (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, handle TEXT NOT NULL, display_name TEXT NOT NULL, board TEXT NOT NULL, score INTEGER NOT NULL, meta TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS scores_board_idx ON scores(board, score DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS scores_player_idx ON scores(player_id, board);
CREATE TABLE IF NOT EXISTS world_saves (player_id TEXT NOT NULL, slot TEXT NOT NULL, data TEXT NOT NULL, play_sec INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (player_id, slot));
CREATE TABLE IF NOT EXISTS guest_merges (guest_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, account_handle TEXT NOT NULL, account_name TEXT NOT NULL, merged_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS player_profiles (player_id TEXT PRIMARY KEY, handle TEXT NOT NULL, display_name TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, context TEXT NOT NULL, vote TEXT NOT NULL, tags TEXT, note TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_events (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, player_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bot_stats (id TEXT PRIMARY KEY, world_id TEXT NOT NULL, handle TEXT NOT NULL, role TEXT NOT NULL, metrics TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fb_game_sessions (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL, handle TEXT NOT NULL, display_name TEXT NOT NULL, authenticated INTEGER NOT NULL DEFAULT 0, origin TEXT NOT NULL, expires_at INTEGER NOT NULL);
`

function toBinding(value: unknown): SQLQueryBindings {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === undefined) return null
  return value as SQLQueryBindings
}

/** One SQL statement and the values it runs with. */
export class SqlStatement {
  constructor(
    private readonly sqlite: Database,
    private readonly sql: string,
    private readonly params: SQLQueryBindings[] = [],
  ) {}

  bind(...values: unknown[]): SqlStatement {
    return new SqlStatement(this.sqlite, this.sql, values.map(toBinding))
  }

  private get statement() {
    return this.sqlite.query(this.sql)
  }

  /** The first row, or null when there is none. */
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return (this.statement.get(...this.params) as T | null) ?? null
  }

  async all<T = Record<string, unknown>>(): Promise<T[]> {
    return this.statement.all(...this.params) as T[]
  }

  /** Runs a write and returns how many rows it changed. */
  async run(): Promise<number> {
    return this.execute()
  }

  execute(): number {
    return Number(this.statement.run(...this.params).changes)
  }
}

export class GameDatabase {
  private readonly sqlite: Database

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.sqlite = new Database(path, { create: true })
    this.sqlite.exec('PRAGMA journal_mode = WAL;')
    this.sqlite.exec('PRAGMA busy_timeout = 5000;')
    this.sqlite.exec(SCHEMA)
  }

  prepare(sql: string): SqlStatement {
    return new SqlStatement(this.sqlite, sql)
  }

  /** Runs every write in one transaction: all of them apply, or none do. */
  async transaction(statements: SqlStatement[]): Promise<void> {
    this.sqlite.transaction(() => {
      for (const statement of statements) statement.execute()
    })()
  }

  close(): void {
    this.sqlite.close()
  }
}
