import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { LegalPage, legalPageFromPath } from './ui/LegalPages'
import './index.css'

const legalPage = legalPageFromPath(window.location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {legalPage ? <LegalPage kind={legalPage} /> : <App />}
  </StrictMode>,
)
