// Local development: Vite for the page, and the real game server behind it for the API and the
// shared worlds. Open http://127.0.0.1:5189.

import { DEV_PAGE_PORT, DEV_SERVER_PORT } from '../vite.config'

const children = [
  Bun.spawn(['bun', '--watch', 'src/server/index.ts'], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      ...process.env,
      PORT: String(DEV_SERVER_PORT),
      APP_ORIGIN: `http://127.0.0.1:${DEV_PAGE_PORT}`,
      // A development run must not re-register the live app's commands with Discord.
      DISCORD_BOT_TOKEN: '',
    },
  }),
  // Vite itself, so stopping this process stops the page server too.
  Bun.spawn(['node', 'node_modules/vite/bin/vite.js'], { stdio: ['ignore', 'inherit', 'inherit'] }),
]

const stop = () => children.forEach((child) => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

// Either one stopping ends the other.
await Promise.race(children.map((child) => child.exited))
stop()
