// The interactions this game answers. Register new commands, autocomplete,
// components and modals here.
import { DISCORD_LAUNCH_COMMAND } from '../../discord/commands'
import { InteractionRegistry } from './registry'
import { launchActivity } from './responses'

export function createGameInteractions(): InteractionRegistry {
  return new InteractionRegistry()
    .chatInput(DISCORD_LAUNCH_COMMAND.name, () => launchActivity())
    // Only arrives when the entry point is set to APP_HANDLER.
    .entryPoint(() => launchActivity())
}
