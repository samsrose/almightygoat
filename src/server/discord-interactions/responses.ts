import {
  CALLBACK_TYPE,
  MAX_AUTOCOMPLETE_CHOICES,
  MESSAGE_FLAG_EPHEMERAL,
  type AutocompleteChoice,
  type AutocompleteResponse,
  type DeferredMessageResponse,
  type DeferredUpdateResponse,
  type LaunchActivityResponse,
  type MessageData,
  type MessageResponse,
  type ModalData,
  type ModalResponse,
  type PongResponse,
  type UpdateMessageResponse,
} from './types'

export function pong(): PongResponse {
  return { type: CALLBACK_TYPE.PONG }
}

/** Opens the app's Activity for the user who triggered the interaction. */
export function launchActivity(): LaunchActivityResponse {
  return { type: CALLBACK_TYPE.LAUNCH_ACTIVITY }
}

/** A reply only the triggering user sees. Mentions in it ping nobody. */
export function privateMessage(content: string): MessageResponse {
  return {
    type: CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MESSAGE_FLAG_EPHEMERAL, allowed_mentions: { parse: [] } },
  }
}

/** Shows a loading state; finish later through Discord's edit-original-response endpoint. */
export function deferMessage(options: { private?: boolean } = {}): DeferredMessageResponse {
  return options.private
    ? { type: CALLBACK_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, data: { flags: MESSAGE_FLAG_EPHEMERAL } }
    : { type: CALLBACK_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE }
}

/** Acknowledges a component or modal without changing the message it came from. */
export function acknowledgeUpdate(): DeferredUpdateResponse {
  return { type: CALLBACK_TYPE.DEFERRED_UPDATE_MESSAGE }
}

/** Edits the message a component or modal came from. */
export function updateMessage(data: MessageData): UpdateMessageResponse {
  return { type: CALLBACK_TYPE.UPDATE_MESSAGE, data }
}

export function autocompleteResult(choices: AutocompleteChoice[]): AutocompleteResponse {
  return {
    type: CALLBACK_TYPE.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices: choices.slice(0, MAX_AUTOCOMPLETE_CHOICES) },
  }
}

export function openModal(data: ModalData): ModalResponse {
  return { type: CALLBACK_TYPE.MODAL, data }
}
