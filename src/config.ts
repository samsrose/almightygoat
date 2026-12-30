// Client build variables, read from `.env` (see `.env.example`).
// Only `VITE_` variables reach the browser bundle, so never put secrets here.

function envValue(name: string): string | null {
  const env = import.meta.env as Record<string, string | undefined>
  const raw = env[name]?.trim()
  return raw ? raw : null
}

export const GAME_ID = envValue('VITE_GAME_ID') ?? 'minicraft-skyward'
export const GAME_VERSION = envValue('VITE_GAME_VERSION') ?? '1.0.0'
export const SITE_URL = envValue('VITE_SITE_URL') ?? 'https://webprojecthosting.com/'

export function discordClientId(): string | null {
  return envValue('VITE_DISCORD_CLIENT_ID')
}
