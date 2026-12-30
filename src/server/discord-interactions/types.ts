// Discord interaction payloads and responses.
// Docs: https://docs.discord.com/developers/interactions/receiving-and-responding

export const INTERACTION_TYPE = {
  PING: 1,
  APPLICATION_COMMAND: 2,
  MESSAGE_COMPONENT: 3,
  APPLICATION_COMMAND_AUTOCOMPLETE: 4,
  MODAL_SUBMIT: 5,
} as const

export const CALLBACK_TYPE = {
  PONG: 1,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
  DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE: 5,
  DEFERRED_UPDATE_MESSAGE: 6,
  UPDATE_MESSAGE: 7,
  APPLICATION_COMMAND_AUTOCOMPLETE_RESULT: 8,
  MODAL: 9,
  LAUNCH_ACTIVITY: 12,
} as const

export const MESSAGE_FLAG_EPHEMERAL = 64
export const MAX_AUTOCOMPLETE_CHOICES = 25

export interface DiscordUser {
  id: string
  username: string
  global_name?: string | null
}

export interface DiscordMember {
  user?: DiscordUser
  nick?: string | null
  roles?: string[]
  permissions?: string
}

export interface DiscordMessage {
  id: string
  channel_id?: string
  content?: string
  flags?: number
  components?: DiscordComponent[]
}

/** A component as Discord sends or accepts it; the fields depend on `type`. */
export interface DiscordComponent {
  type: number
  custom_id?: string
  value?: unknown
  values?: string[]
  component?: DiscordComponent
  components?: DiscordComponent[]
  [field: string]: unknown
}

export interface ResolvedData {
  users?: Record<string, DiscordUser>
  members?: Record<string, DiscordMember>
  roles?: Record<string, { id: string; name: string }>
  channels?: Record<string, { id: string; name?: string; type: number }>
  messages?: Record<string, DiscordMessage>
  attachments?: Record<string, { id: string; filename: string; url: string }>
}

export interface CommandOption {
  name: string
  type: number
  value?: string | number | boolean
  options?: CommandOption[]
  focused?: boolean
}

export interface ApplicationCommandData {
  id: string
  name: string
  type: number
  resolved?: ResolvedData
  options?: CommandOption[]
  guild_id?: string
  target_id?: string
}

export interface MessageComponentData {
  custom_id: string
  component_type: number
  values?: string[]
  resolved?: ResolvedData
}

export interface ModalSubmitData {
  custom_id: string
  components: DiscordComponent[]
  resolved?: ResolvedData
}

interface InteractionBase<T extends number, D> {
  id: string
  application_id: string
  type: T
  data: D
  /** Credential for follow-up responses. Never log it. */
  token: string
  version: number
  guild_id?: string
  channel_id?: string
  member?: DiscordMember
  user?: DiscordUser
  message?: DiscordMessage
  locale?: string
  guild_locale?: string
  context?: number
}

export type CommandInteraction = InteractionBase<
  typeof INTERACTION_TYPE.APPLICATION_COMMAND,
  ApplicationCommandData
>
export type ComponentInteraction = InteractionBase<
  typeof INTERACTION_TYPE.MESSAGE_COMPONENT,
  MessageComponentData
>
export type AutocompleteInteraction = InteractionBase<
  typeof INTERACTION_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE,
  ApplicationCommandData
>
export type ModalInteraction = InteractionBase<typeof INTERACTION_TYPE.MODAL_SUBMIT, ModalSubmitData>

export interface MessageData {
  tts?: boolean
  content?: string
  embeds?: Record<string, unknown>[]
  allowed_mentions?: { parse?: string[]; roles?: string[]; users?: string[]; replied_user?: boolean }
  flags?: number
  components?: DiscordComponent[]
  attachments?: Record<string, unknown>[]
  poll?: Record<string, unknown>
}

export interface AutocompleteChoice {
  name: string
  value: string | number
}

export interface ModalData {
  custom_id: string
  title: string
  components: DiscordComponent[]
}

export interface PongResponse {
  type: typeof CALLBACK_TYPE.PONG
}
export interface MessageResponse {
  type: typeof CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE
  data: MessageData
}
export interface DeferredMessageResponse {
  type: typeof CALLBACK_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE
  data?: { flags?: number }
}
export interface DeferredUpdateResponse {
  type: typeof CALLBACK_TYPE.DEFERRED_UPDATE_MESSAGE
}
export interface UpdateMessageResponse {
  type: typeof CALLBACK_TYPE.UPDATE_MESSAGE
  data: MessageData
}
export interface AutocompleteResponse {
  type: typeof CALLBACK_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT
  data: { choices: AutocompleteChoice[] }
}
export interface ModalResponse {
  type: typeof CALLBACK_TYPE.MODAL
  data: ModalData
}
export interface LaunchActivityResponse {
  type: typeof CALLBACK_TYPE.LAUNCH_ACTIVITY
}

type BasicResponse = MessageResponse | DeferredMessageResponse | LaunchActivityResponse
type UpdateResponse = DeferredUpdateResponse | UpdateMessageResponse

export type CommandResponse = BasicResponse | ModalResponse
export type ComponentResponse = BasicResponse | UpdateResponse | ModalResponse
export type ModalSubmitResponse = BasicResponse | UpdateResponse

export type InteractionResponse =
  | PongResponse
  | BasicResponse
  | UpdateResponse
  | AutocompleteResponse
  | ModalResponse
