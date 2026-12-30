import { DISCORD_COMMAND_TYPE, type DiscordCommandType } from '../../discord/commands'
import type {
  AutocompleteInteraction,
  AutocompleteResponse,
  CommandInteraction,
  CommandResponse,
  ComponentInteraction,
  ComponentResponse,
  ModalInteraction,
  ModalSubmitResponse,
} from './types'

/** Answers one interaction. Discord waits 3 seconds for the reply. */
export type InteractionHandler<I, R> = (interaction: I) => R | Promise<R>

export type CommandHandler = InteractionHandler<CommandInteraction, CommandResponse>
export type AutocompleteHandler = InteractionHandler<AutocompleteInteraction, AutocompleteResponse>
export type ComponentHandler = InteractionHandler<ComponentInteraction, ComponentResponse>
export type ModalHandler = InteractionHandler<ModalInteraction, ModalSubmitResponse>

export interface RegisteredHandler<H> {
  /** The key the handler was registered under, safe to log. */
  key: string
  handler: H
}

class HandlerTable<H> {
  private readonly entries = new Map<string, H>()

  constructor(private readonly kind: string) {}

  add(key: string, handler: H): void {
    if (!key) throw new Error(`Discord ${this.kind} handler needs a name.`)
    if (this.entries.has(key)) throw new Error(`Discord ${this.kind} handler "${key}" is already registered.`)
    this.entries.set(key, handler)
  }

  find(key: string): RegisteredHandler<H> | undefined {
    const handler = this.entries.get(key)
    return handler ? { key, handler } : undefined
  }

  /** Exact custom_id first, then the part before the first `:`. */
  findCustomId(customId: string): RegisteredHandler<H> | undefined {
    const exact = this.find(customId)
    if (exact) return exact
    const separator = customId.indexOf(':')
    return separator > 0 ? this.find(customId.slice(0, separator)) : undefined
  }
}

const ENTRY_POINT_KEY = 'entry-point'

/** Maps commands, autocomplete, components and modals to the functions that answer them. */
export class InteractionRegistry {
  private readonly commands: Record<DiscordCommandType, HandlerTable<CommandHandler>> = {
    [DISCORD_COMMAND_TYPE.CHAT_INPUT]: new HandlerTable('chat input command'),
    [DISCORD_COMMAND_TYPE.USER]: new HandlerTable('user command'),
    [DISCORD_COMMAND_TYPE.MESSAGE]: new HandlerTable('message command'),
    [DISCORD_COMMAND_TYPE.PRIMARY_ENTRY_POINT]: new HandlerTable('entry point'),
  }
  private readonly autocompletes = new HandlerTable<AutocompleteHandler>('autocomplete')
  private readonly components = new HandlerTable<ComponentHandler>('component')
  private readonly modals = new HandlerTable<ModalHandler>('modal')

  chatInput(name: string, handler: CommandHandler): this {
    this.commands[DISCORD_COMMAND_TYPE.CHAT_INPUT].add(name, handler)
    return this
  }

  userCommand(name: string, handler: CommandHandler): this {
    this.commands[DISCORD_COMMAND_TYPE.USER].add(name, handler)
    return this
  }

  messageCommand(name: string, handler: CommandHandler): this {
    this.commands[DISCORD_COMMAND_TYPE.MESSAGE].add(name, handler)
    return this
  }

  /** An app has one entry point, so this handler answers it whatever its name is. */
  entryPoint(handler: CommandHandler): this {
    this.commands[DISCORD_COMMAND_TYPE.PRIMARY_ENTRY_POINT].add(ENTRY_POINT_KEY, handler)
    return this
  }

  /** Suggestions for the autocomplete options of a chat input command. */
  autocomplete(commandName: string, handler: AutocompleteHandler): this {
    this.autocompletes.add(commandName, handler)
    return this
  }

  /** Matches `customId` exactly, or any `customId:details` id. */
  component(customId: string, handler: ComponentHandler): this {
    this.components.add(customId, handler)
    return this
  }

  /** Matches `customId` exactly, or any `customId:details` id. */
  modal(customId: string, handler: ModalHandler): this {
    this.modals.add(customId, handler)
    return this
  }

  findCommand(type: DiscordCommandType, name: string) {
    return this.commands[type].find(type === DISCORD_COMMAND_TYPE.PRIMARY_ENTRY_POINT ? ENTRY_POINT_KEY : name)
  }

  findAutocomplete(commandName: string) {
    return this.autocompletes.find(commandName)
  }

  findComponent(customId: string) {
    return this.components.findCustomId(customId)
  }

  findModal(customId: string) {
    return this.modals.findCustomId(customId)
  }
}
