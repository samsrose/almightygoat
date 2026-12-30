import { DISCORD_COMMAND_TYPE, DISCORD_LAUNCH_COMMAND, type DiscordCommandType } from '../../discord/commands'
import type { InteractionHandler, InteractionRegistry, RegisteredHandler } from './registry'
import { autocompleteResult, pong, privateMessage } from './responses'
import {
  CALLBACK_TYPE,
  INTERACTION_TYPE,
  MAX_AUTOCOMPLETE_CHOICES,
  type AutocompleteInteraction,
  type CommandInteraction,
  type ComponentInteraction,
  type InteractionResponse,
  type ModalInteraction,
} from './types'

export type InteractionLogger = Pick<Console, 'warn'>

export interface DispatchOptions {
  registry: InteractionRegistry
  log?: InteractionLogger
  /** How long a handler may take before Discord gets the error reply. */
  handlerTimeoutMs?: number
}

export interface DispatchResult {
  status: 200 | 400
  /** Serialized JSON body. */
  body: string
}

const DEFAULT_HANDLER_TIMEOUT_MS = 2_500

const LAUNCH_HINT = `Use /${DISCORD_LAUNCH_COMMAND.name} to launch Adventures of the Almighty.`
const ERROR_MESSAGE = 'Something went wrong. Try again.'

const COMMAND_CALLBACKS: readonly number[] = [
  CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
  CALLBACK_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
  CALLBACK_TYPE.MODAL,
  CALLBACK_TYPE.LAUNCH_ACTIVITY,
]
const COMPONENT_CALLBACKS: readonly number[] = [
  ...COMMAND_CALLBACKS,
  CALLBACK_TYPE.DEFERRED_UPDATE_MESSAGE,
  CALLBACK_TYPE.UPDATE_MESSAGE,
]
const MODAL_CALLBACKS: readonly number[] = [
  CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
  CALLBACK_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
  CALLBACK_TYPE.DEFERRED_UPDATE_MESSAGE,
  CALLBACK_TYPE.UPDATE_MESSAGE,
  CALLBACK_TYPE.LAUNCH_ACTIVITY,
]
const AUTOCOMPLETE_CALLBACKS: readonly number[] = [CALLBACK_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT]

const COMMAND_TYPES: readonly number[] = Object.values(DISCORD_COMMAND_TYPE)

class InvalidResponseError extends Error {
  override name = 'InvalidResponseError'
}

class HandlerTimeoutError extends Error {
  override name = 'HandlerTimeoutError'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function reply(response: InteractionResponse): DispatchResult {
  return { status: 200, body: JSON.stringify(response) }
}

/** Error class and the source location that threw. The message is left out because it may hold a token. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-Error thrown'
  const name = /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error'
  const stack = error.stack ?? ''
  const messageAt = error.message ? stack.indexOf(error.message) : -1
  const frame = stack
    .slice(messageAt === -1 ? 0 : messageAt + error.message.length)
    .split('\n')
    .find((line) => /^\s*at\s/.test(line))
  const location = frame?.match(/([\w.-]+\.[cm]?[jt]sx?:\d+:\d+)/)?.[1]
  return location ? `${name} at ${location}` : name
}

async function runWithTimeout<I, R>(handler: InteractionHandler<I, R>, interaction: I, timeoutMs: number) {
  const result = handler(interaction)
  if (typeof (result as PromiseLike<R> | null)?.then !== 'function') return result
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HandlerTimeoutError()), timeoutMs)
  })
  try {
    return await Promise.race([Promise.resolve(result), timeout])
  } finally {
    clearTimeout(timer)
  }
}

function checkResponse(response: unknown, allowed: readonly number[]): asserts response is InteractionResponse {
  if (!isRecord(response) || typeof response.type !== 'number' || !allowed.includes(response.type)) {
    throw new InvalidResponseError()
  }
  const needsData =
    response.type === CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE ||
    response.type === CALLBACK_TYPE.UPDATE_MESSAGE ||
    response.type === CALLBACK_TYPE.MODAL
  if (needsData && !isRecord(response.data)) throw new InvalidResponseError()
  if (response.type === CALLBACK_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT) {
    const choices = isRecord(response.data) ? response.data.choices : undefined
    if (!Array.isArray(choices) || choices.length > MAX_AUTOCOMPLETE_CHOICES) throw new InvalidResponseError()
  }
}

interface Route<I, R> {
  kind: string
  interaction: I
  registered: RegisteredHandler<InteractionHandler<I, R>> | undefined
  allowed: readonly number[]
  unhandled: () => InteractionResponse
  failed: () => InteractionResponse
}

/** Sends a verified interaction to its registered handler. Always yields a reply Discord can read. */
export async function dispatchInteraction(payload: unknown, options: DispatchOptions): Promise<DispatchResult> {
  if (!isRecord(payload) || !Number.isInteger(payload.type)) {
    return { status: 400, body: JSON.stringify({ error: 'Invalid interaction.' }) }
  }

  const { registry } = options
  const log = options.log ?? console
  const warn = (message: string) => {
    try {
      log.warn(`[discord-interactions] ${message}`)
    } catch {
      // Logging must never stop the reply.
    }
  }
  const failedMessage = () => privateMessage(ERROR_MESSAGE)

  const answer = async <I, R>({ kind, interaction, registered, allowed, unhandled, failed }: Route<I, R>) => {
    if (!registered) return reply(unhandled())
    try {
      const response = await runWithTimeout(
        registered.handler,
        interaction,
        options.handlerTimeoutMs ?? DEFAULT_HANDLER_TIMEOUT_MS,
      )
      checkResponse(response, allowed)
      return reply(response)
    } catch (error) {
      warn(`${kind} handler "${registered.key}" failed: ${describeError(error)}`)
      return reply(failed())
    }
  }

  const data = isRecord(payload.data) ? payload.data : {}
  const name = typeof data.name === 'string' ? data.name : ''
  const customId = typeof data.custom_id === 'string' ? data.custom_id : ''

  switch (payload.type) {
    case INTERACTION_TYPE.PING:
      return reply(pong())

    case INTERACTION_TYPE.APPLICATION_COMMAND: {
      const commandType = data.type ?? DISCORD_COMMAND_TYPE.CHAT_INPUT
      const known = typeof commandType === 'number' && COMMAND_TYPES.includes(commandType)
      return answer({
        kind: 'command',
        interaction: payload as unknown as CommandInteraction,
        registered: known ? registry.findCommand(commandType as DiscordCommandType, name) : undefined,
        allowed: COMMAND_CALLBACKS,
        unhandled: () => privateMessage(LAUNCH_HINT),
        failed: failedMessage,
      })
    }

    case INTERACTION_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE:
      return answer({
        kind: 'autocomplete',
        interaction: payload as unknown as AutocompleteInteraction,
        registered: registry.findAutocomplete(name),
        allowed: AUTOCOMPLETE_CALLBACKS,
        unhandled: () => autocompleteResult([]),
        failed: () => autocompleteResult([]),
      })

    case INTERACTION_TYPE.MESSAGE_COMPONENT:
      return answer({
        kind: 'component',
        interaction: payload as unknown as ComponentInteraction,
        registered: registry.findComponent(customId),
        allowed: COMPONENT_CALLBACKS,
        unhandled: () => privateMessage(`This control is no longer available. ${LAUNCH_HINT}`),
        failed: failedMessage,
      })

    case INTERACTION_TYPE.MODAL_SUBMIT:
      return answer({
        kind: 'modal',
        interaction: payload as unknown as ModalInteraction,
        registered: registry.findModal(customId),
        allowed: MODAL_CALLBACKS,
        unhandled: () => privateMessage(`This form is no longer available. ${LAUNCH_HINT}`),
        failed: failedMessage,
      })

    default:
      warn(`unhandled interaction type ${String(payload.type)}`)
      return reply(privateMessage(LAUNCH_HINT))
  }
}
