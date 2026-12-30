import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Where `bun run dev` serves the page, and the game server behind it. */
export const DEV_PAGE_PORT = 5189
export const DEV_SERVER_PORT = 5190

const gameServer = `http://127.0.0.1:${DEV_SERVER_PORT}`

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'simpleanalytics',
      transformIndexHtml(html) {
        const file = mode === 'development' ? 'latest.dev.js' : 'latest.js'
        return {
          html,
          tags: [
            {
              tag: 'script',
              attrs: {
                async: true,
                src: `https://scripts.simpleanalyticscdn.com/${file}`,
              },
              injectTo: 'head',
            },
          ],
        }
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: DEV_PAGE_PORT,
    strictPort: true,
    // Lets an ngrok tunnel reach the page, for testing the Discord Activity locally.
    allowedHosts: ['.ngrok-free.app'],
    fs: {
      // Vite's defaults, plus the local game database, which a tunnel would otherwise expose.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '*.sqlite*',
      ],
    },
    proxy: {
      '/api': gameServer,
      '/healthz': gameServer,
      '/colyseus': { target: gameServer, ws: true },
    },
  },
  build: { outDir: 'dist/client', emptyOutDir: true, chunkSizeWarningLimit: 900 },
}))
