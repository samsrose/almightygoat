import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Where `bun run dev` serves the page, and the game server behind it. */
export const DEV_PAGE_PORT = 5189
export const DEV_SERVER_PORT = 5190

const gameServer = `http://127.0.0.1:${DEV_SERVER_PORT}`

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: DEV_PAGE_PORT,
    strictPort: true,
    proxy: {
      '/api': gameServer,
      '/healthz': gameServer,
      '/colyseus': { target: gameServer, ws: true },
    },
  },
  build: { outDir: 'dist/client', emptyOutDir: true, chunkSizeWarningLimit: 900 },
})
