// discord.js bot for launching the Activity from inside Discord.
//
// When DISCORD_BOT_TOKEN is set, the Bun server logs in a discord.js gateway
// client (Guilds intent only; no privileged intents). While the client is
// connected, Discord sends this app's interactions over the gateway:
//   - /goat (CHAT_INPUT): answered with interaction.launchActivity(), which
//     sends callback type 12 (LAUNCH_ACTIVITY) and opens the Activity for the
//     user in that channel.
//   - App Launcher entry point (PRIMARY_ENTRY_POINT, type 4): the registered
//     handler is DISCORD_LAUNCH_ACTIVITY, so Discord launches the Activity
//     without calling us. If an entry point interaction does arrive (handler
//     APP_HANDLER), it is answered the same way.
// POST /api/discord/interactions stays in place: it answers the Developer
// Portal's signed PING and handles the same commands when the gateway is not
// connected.
import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  type Interaction,
} from 'discord.js'
import { DISCORD_LAUNCH_COMMAND } from '../discord/commands'

export type BotInteractionOutcome = 'launched' | 'hinted' | 'ignored' | 'failed'

const OTHER_COMMAND_HINT = `Use /${DISCORD_LAUNCH_COMMAND.name} to launch Adventures of the Almighty.`
const LAUNCH_FAILED_MESSAGE = 'Could not launch Adventures of the Almighty. Try again.'

type BotLogger = Pick<Console, 'log' | 'warn'>

/** Answers one interaction received over the Discord gateway. */
export async function answerBotInteraction(
  interaction: Interaction,
): Promise<Exclude<BotInteractionOutcome, 'failed'>> {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === DISCORD_LAUNCH_COMMAND.name) {
      await interaction.launchActivity()
      return 'launched'
    }
    await interaction.reply({
      content: OTHER_COMMAND_HINT,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
    return 'hinted'
  }
  if (interaction.isPrimaryEntryPointCommand()) {
    await interaction.launchActivity()
    return 'launched'
  }
  return 'ignored'
}

/** Handles one gateway interaction; logs failures and tells the user when possible. */
export async function handleBotInteraction(
  interaction: Interaction,
  log: Pick<Console, 'warn'> = console,
): Promise<BotInteractionOutcome> {
  try {
    return await answerBotInteraction(interaction)
  } catch (error) {
    log.warn(
      `[discord-bot] Could not answer interaction: ${error instanceof Error ? error.message : String(error)}`,
    )
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction
        .reply({
          content: LAUNCH_FAILED_MESSAGE,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        })
        .catch(() => {})
    }
    return 'failed'
  }
}

/**
 * Logs in the discord.js gateway bot. Needs only DISCORD_BOT_TOKEN; the bot
 * must be installed in the server for interactions to arrive. Login or gateway
 * failures log a warning and never stop the HTTP server.
 */
export function startDiscordBot(options: { botToken: string; log?: BotLogger }): Client {
  const log = options.log ?? console
  const client = new Client({ intents: [GatewayIntentBits.Guilds] })
  client.on(Events.Error, (error) => log.warn(`[discord-bot] Gateway error: ${error.message}`))
  client.on(Events.ShardError, (error, shardId) =>
    log.warn(`[discord-bot] Gateway error (shard ${shardId}): ${error.message}`),
  )
  client.on(Events.Warn, (message) => log.warn(`[discord-bot] ${message}`))
  client.once(Events.ClientReady, (ready) => {
    log.log(`[discord-bot] Logged in as ${ready.user.tag} (gateway interactions on)`)
  })
  client.on(Events.InteractionCreate, (interaction) => {
    void handleBotInteraction(interaction, log)
  })
  void client.login(options.botToken).catch((error: unknown) => {
    log.warn(
      `[discord-bot] Could not log in: ${error instanceof Error ? error.message : String(error)} (HTTP interactions endpoint still works)`,
    )
  })
  return client
}
