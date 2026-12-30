// Self-hosted Bun server for Vultr / Docker: serves the built client, runs the Hono
// Worker app with SQLite in place of D1, and handles realtime rooms in this process.
//
// Environment:
//   PORT                     HTTP port (default 3000)
//   APP_ORIGIN               Public origin, e.g. https://game.example.com (needed behind a proxy)
//   DATA_DIR                 Folder for the SQLite file (default ./data)
//   STATIC_DIR               Built client folder (default ./dist/client)
//   ADMIN_METRICS_SECRET     Optional secret for GET /api/admin/metrics
//   DISCORD_CLIENT_ID        Discord Activity app id (defaults to VITE_DISCORD_CLIENT_ID)
//   DISCORD_CLIENT_SECRET    Discord Activity app secret (stays on the server)
//   DISCORD_BOT_TOKEN        Bot token: registers the App Launcher entry point and /goat at startup
//   DISCORD_PUBLIC_KEY       App Public Key (hex): verifies signed /api/discord/interactions requests

import { resolve, sep } from 'node:path'
import { createWorkerApp, type WorkerEnv } from '../worker/index'
import { discordApplicationId, syncDiscordCommands } from './discord-commands'
import { SqliteD1 } from './d1-sqlite'
import { REALTIME_PATH, RealtimeHub } from './realtime'

function createAssets(rootDir: string) {
  const root = resolve(rootDir)
  const indexFile = Bun.file(resolve(root, 'index.html'))

  return {
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 })
      }
      const url = new URL(request.url)
      let pathname: string
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        return new Response('Bad Request', { status: 400 })
      }
      const target = resolve(root, `.${pathname}`)
      if (target !== root && !target.startsWith(root + sep)) {
        return new Response('Not found', { status: 404 })
      }

      if (pathname !== '/' && (await Bun.file(target).exists())) {
        const file = Bun.file(target)
        return new Response(request.method === 'HEAD' ? null : file, {
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'Cache-Control': pathname.startsWith('/assets/')
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
          },
        })
      }
      if (/\.[a-z0-9]+$/i.test(pathname)) {
        return new Response('Not found', { status: 404 })
      }
      if (!(await indexFile.exists())) {
        return new Response('Client build not found. Run `bun run build` first.', { status: 500 })
      }
      return new Response(request.method === 'HEAD' ? null : indexFile, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
      })
    },
  }
}

const port = Number(process.env.PORT ?? 3000)
const dataDir = resolve(process.env.DATA_DIR ?? resolve(import.meta.dir, '../../data'))
const staticDir = resolve(process.env.STATIC_DIR ?? resolve(import.meta.dir, '../../dist/client'))
const dbPath = resolve(dataDir, 'game.sqlite')

const database = new SqliteD1(dbPath)
const hub = new RealtimeHub()
hub.start()

const env: WorkerEnv = {
  APP_ORIGIN: process.env.APP_ORIGIN?.trim() || undefined,
  ADMIN_METRICS_SECRET: process.env.ADMIN_METRICS_SECRET?.trim() || undefined,
  DISCORD_CLIENT_ID: discordApplicationId(process.env),
  DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET?.trim() || undefined,
  DISCORD_BOT_TOKEN: process.env.DISCORD_BOT_TOKEN?.trim() || undefined,
  DISCORD_PUBLIC_KEY: process.env.DISCORD_PUBLIC_KEY?.trim() || undefined,
  DB: database as unknown as D1Database,
  REALTIME: hub.namespace() as unknown as DurableObjectNamespace,
  ASSETS: createAssets(staticDir) as unknown as Fetcher,
}

const app = createWorkerApp()
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext

const server = Bun.serve({
  port,
  hostname: '0.0.0.0',
  idleTimeout: 60,
  fetch(request, bunServer) {
    const url = new URL(request.url)
    if (url.pathname === REALTIME_PATH) {
      return hub.upgrade(request, bunServer)
    }
    return app.fetch(request, env, ctx)
  },
  websocket: hub.websocket,
})

console.log(`Adventures of the Almighty on http://0.0.0.0:${server.port}`)
console.log(`Static files: ${staticDir}`)
console.log(`SQLite: ${dbPath}`)
console.log(`APP_ORIGIN: ${env.APP_ORIGIN ?? '(not set: loopback HTTP only)'}`)
console.log(
  `DISCORD_PUBLIC_KEY: ${env.DISCORD_PUBLIC_KEY ? 'set (interactions endpoint on)' : '(not set: /api/discord/interactions returns 503)'}`,
)
console.log(
  `DISCORD_BOT_TOKEN: ${env.DISCORD_BOT_TOKEN ? 'set' : '(not set: launch commands are not registered)'}`,
)

// Register/refresh the App Launcher entry point and /goat with Discord. Failures only log a
// warning; temporary errors (network, 5xx) get two more tries in case Discord is not ready yet.
if (env.DISCORD_CLIENT_ID && env.DISCORD_BOT_TOKEN) {
  const applicationId = env.DISCORD_CLIENT_ID
  const botToken = env.DISCORD_BOT_TOKEN
  const registerCommands = async (attempt: number): Promise<void> => {
    try {
      const result = await syncDiscordCommands({ applicationId, botToken })
      console.log(
        `[discord-commands] App Launcher entry point: ${result.entryPoint}; /goat: ${result.launchCommand}`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const permanent = / failed \((401|403|404)\)/.test(message)
      if (attempt < 3 && !permanent) {
        console.warn(`[discord-commands] Attempt ${attempt} failed, retrying: ${message}`)
        setTimeout(() => void registerCommands(attempt + 1), attempt * 10_000)
      } else {
        console.warn(`[discord-commands] Could not register commands: ${message}`)
      }
    }
  }
  void registerCommands(1)
} else {
  console.log('[discord-commands] Set DISCORD_CLIENT_ID or VITE_DISCORD_CLIENT_ID and DISCORD_BOT_TOKEN to register the launch commands.')
}
