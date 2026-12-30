// Turns what happened to this player into sounds, messages, panels and progress.

import { audio } from '../assets/audio'
import type { ActorEvent } from '../game/engine-events'
import type { StationType } from '../game/types'
import { progress } from '../net/progress'
import { gameSdk } from '../sdk/freebuff-game-sdk'
import type { GameSession } from '../session/game-session'

export interface FeedbackPrompt {
  title: string
  subtitle: string
  context: string
}

export interface EventScreens {
  toast: (text: string) => void
  openStation: (station: StationType) => void
  openChest: (chestId: string) => void
  openTrader: () => void
  askFeedback: (prompt: FeedbackPrompt) => void
}

/** Saves a private world at a milestone; the server does this for shared ones. */
function keepMilestone(session: GameSession): void {
  if (session.shared) return
  progress.saveWorld(session.engine, { remote: 'now' })
  progress.recordEngine(session.engine)
}

export function handleActorEvent(session: GameSession, event: ActorEvent, screens: EventScreens): void {
  switch (event.type) {
    case 'sound':
      audio.play(event.sound)
      break
    case 'toast':
      screens.toast(event.text)
      break
    case 'openStation':
      screens.openStation(event.station)
      break
    case 'openChest':
      screens.openChest(event.chestId)
      break
    case 'openTrader':
      screens.openTrader()
      break
    case 'questCompleted': {
      const quest = session.engine.quests.find((q) => q.id === event.questId)
      if (!quest) return
      screens.toast(`Completed ${quest.title}`)
      gameSdk.reportProgress({ chapter: quest.id, completed: true, xpDelta: quest.rewardScore })
      keepMilestone(session)
      screens.askFeedback({
        title: `Chapter ${quest.index} cleared`,
        subtitle: quest.title,
        context: `chapter:${quest.id}`,
      })
      break
    }
    case 'bossDefeated':
      screens.toast(`Defeated ${event.name}`)
      gameSdk.reportProgress({
        level: `boss:${event.kind}`,
        completed: true,
        xpDelta: 500,
        prizeId: `slayer_${event.kind}`,
        prizeLabel: `${event.name} Slayer`,
      })
      keepMilestone(session)
      screens.askFeedback({
        title: `${event.name} defeated`,
        subtitle: 'How was that boss fight?',
        context: `boss:${event.kind}`,
      })
      break
    case 'scoreRushFinished':
      screens.toast(`Score rush finished with ${event.score} points`)
      if (!session.shared) progress.recordEngine(session.engine)
      screens.askFeedback({
        title: 'Score rush complete',
        subtitle: `Final score ${event.score}`,
        context: 'mode:score_rush',
      })
      break
  }
}
