import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { isInDiscordActivity } from './sdk/discord'
import { DiscordOnlyPage } from './ui/DiscordOnlyPage'
import { LegalPage, legalPageFromPath } from './ui/LegalPages'
import './index.css'

const legalPage = legalPageFromPath(window.location.pathname)
const inDiscord = isInDiscordActivity()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {legalPage ? <LegalPage kind={legalPage} /> : inDiscord ? <App /> : <DiscordOnlyPage />}
  </StrictMode>,
)
