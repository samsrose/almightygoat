import { useEffect } from 'react'
import { TitleBackdrop } from './TitleBackdrop'

/** Shown when the game is opened in a normal web browser instead of Discord. */
export function DiscordOnlyPage() {
  useEffect(() => {
    document.title = 'Adventures of the Almighty'
    document.documentElement.dataset.theme = 'dark'
  }, [])

  return (
    <div className="mb-title-screen mb-discord-only">
      <TitleBackdrop />
      <div className="fb-dialog mb-home-card mb-discord-only-card">
        <h1>Please use discord</h1>
      </div>
      <nav className="mb-legal-links" aria-label="Legal">
        <a href="/tos">Terms of Service</a>
        <a href="/pp">Privacy Policy</a>
      </nav>
    </div>
  )
}
