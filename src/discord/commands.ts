// Shared Discord command definitions for launching the Activity.
// Docs: https://docs.discord.com/developers/interactions/application-commands
//
// Used to register the commands with Discord and to answer signed interactions.

export const DISCORD_COMMAND_TYPE = {
  /** Slash command typed in chat, e.g. /goat. */
  CHAT_INPUT: 1,
  /** Context menu command on a user. */
  USER: 2,
  /** Context menu command on a message. */
  MESSAGE: 3,
  /** PRIMARY_ENTRY_POINT: the app's entry in the App Launcher (one per app). */
  PRIMARY_ENTRY_POINT: 4,
} as const

export type DiscordCommandType = (typeof DISCORD_COMMAND_TYPE)[keyof typeof DISCORD_COMMAND_TYPE]

export const DISCORD_ENTRY_POINT_HANDLER = {
  /** The app receives the interaction and must answer (for example with LAUNCH_ACTIVITY). */
  APP_HANDLER: 1,
  /** Discord launches the Activity itself and posts the follow-up message. */
  DISCORD_LAUNCH_ACTIVITY: 2,
} as const

/** App Launcher entry point. Handler 2 lets Discord start the Activity without calling us. */
export const DISCORD_ENTRY_POINT_COMMAND = {
  name: 'launch',
  description: 'Launch Adventures of the Almighty',
  type: DISCORD_COMMAND_TYPE.PRIMARY_ENTRY_POINT,
  handler: DISCORD_ENTRY_POINT_HANDLER.DISCORD_LAUNCH_ACTIVITY,
} as const

/** Slash command answered by POST /api/discord/interactions with LAUNCH_ACTIVITY (type 12). */
export const DISCORD_LAUNCH_COMMAND = {
  name: 'goat',
  description: 'Launch Adventures of the Almighty in this channel',
  type: DISCORD_COMMAND_TYPE.CHAT_INPUT,
} as const
