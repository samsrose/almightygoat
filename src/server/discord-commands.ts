// Keeps the Discord Activity's global commands registered with the Discord API:
//   - PRIMARY_ENTRY_POINT (type 4) "launch": the app's entry in the App Launcher.
//     Handler 2 (DISCORD_LAUNCH_ACTIVITY) makes Discord launch the Activity itself
//     and post the follow-up message in the channel.
//   - CHAT_INPUT (type 1) "/goat": answered by POST /api/discord/interactions with
//     LAUNCH_ACTIVITY (type 12), which opens the Activity for the user in that channel.
//
// Idempotent; run when the server starts. Needs the app's bot token.
// Docs: https://docs.discord.com/developers/interactions/application-commands
import {
  DISCORD_ENTRY_POINT_COMMAND,
  DISCORD_ENTRY_POINT_HANDLER,
  DISCORD_LAUNCH_COMMAND,
} from '../discord/commands.ts'

const DISCORD_API = 'https://discord.com/api/v10'

export function discordApplicationId(env: Record<string, string | undefined>): string | undefined {
  return env.DISCORD_CLIENT_ID?.trim() || env.VITE_DISCORD_CLIENT_ID?.trim() || undefined
}

interface DiscordApiCommand {
  id: string
  name: string
  description?: string
  type: number
  handler?: number
}

export type DiscordCommandSyncAction = 'created' | 'updated' | 'unchanged'

export interface DiscordCommandSyncResult {
  /** App Launcher entry point command. */
  entryPoint: DiscordCommandSyncAction
  /** /goat slash command. */
  launchCommand: DiscordCommandSyncAction | 'skipped'
}

export async function syncDiscordCommands(options: {
  applicationId: string
  botToken: string
  mode?: 'all' | 'entry-point' | 'check-entry-point'
  fetchImpl?: typeof fetch
}): Promise<DiscordCommandSyncResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const base = `${DISCORD_API}/applications/${encodeURIComponent(options.applicationId)}/commands`
  const headers = {
    Authorization: `Bot ${options.botToken}`,
    'Content-Type': 'application/json',
  }

  const call = async (method: string, url: string, body?: unknown): Promise<unknown> => {
    let response: Response
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      throw new Error(
        `Discord API unreachable during ${method} ${url}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`Discord API ${method} ${url} failed (${response.status}): ${detail.slice(0, 240)}`)
    }
    return response.json().catch(() => null)
  }

  const listed = await call('GET', base)
  if (!Array.isArray(listed)) throw new Error('Discord API returned an unexpected command list.')
  const existing = listed as DiscordApiCommand[]

  let entryPoint: DiscordCommandSyncAction = 'unchanged'
  const entry = existing.find(
    (command) => command && command.type === DISCORD_ENTRY_POINT_COMMAND.type,
  )
  if (options.mode === 'check-entry-point') {
    // Discord's default name and description can differ from the project's.
    if (!entry) throw new Error('No global entry point found. Enable Activities in the Discord Developer Portal.')
    if (entry.handler !== DISCORD_ENTRY_POINT_HANDLER.DISCORD_LAUNCH_ACTIVITY) {
      throw new Error('The entry point is configured for the app to handle instead of Discord launching the Activity.')
    }
    return { entryPoint, launchCommand: 'skipped' }
  }
  if (entry) {
    const matches =
      entry.name === DISCORD_ENTRY_POINT_COMMAND.name &&
      entry.description === DISCORD_ENTRY_POINT_COMMAND.description &&
      entry.handler === DISCORD_ENTRY_POINT_HANDLER.DISCORD_LAUNCH_ACTIVITY
    if (!matches) {
      await call('PATCH', `${base}/${encodeURIComponent(entry.id)}`, {
        name: DISCORD_ENTRY_POINT_COMMAND.name,
        description: DISCORD_ENTRY_POINT_COMMAND.description,
        handler: DISCORD_ENTRY_POINT_HANDLER.DISCORD_LAUNCH_ACTIVITY,
      })
      entryPoint = 'updated'
    }
  } else {
    await call('POST', base, DISCORD_ENTRY_POINT_COMMAND)
    entryPoint = 'created'
  }

  if (options.mode === 'entry-point') return { entryPoint, launchCommand: 'skipped' }

  let launchCommand: DiscordCommandSyncAction = 'unchanged'
  const launch = existing.find(
    (command) =>
      command &&
      command.type === DISCORD_LAUNCH_COMMAND.type &&
      command.name === DISCORD_LAUNCH_COMMAND.name,
  )
  if (launch) {
    if (launch.description !== DISCORD_LAUNCH_COMMAND.description) {
      await call('PATCH', `${base}/${encodeURIComponent(launch.id)}`, {
        name: DISCORD_LAUNCH_COMMAND.name,
        description: DISCORD_LAUNCH_COMMAND.description,
      })
      launchCommand = 'updated'
    }
  } else {
    await call('POST', base, {
      name: DISCORD_LAUNCH_COMMAND.name,
      description: DISCORD_LAUNCH_COMMAND.description,
      type: DISCORD_LAUNCH_COMMAND.type,
    })
    launchCommand = 'created'
  }

  return { entryPoint, launchCommand }
}
