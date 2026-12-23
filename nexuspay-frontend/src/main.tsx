import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// After an update, a page that is still open asks for files that are gone. Reloading fetches the new ones.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('nexus-reload'))
  // Once is enough. If it fails again right away, something else is wrong and the error page explains it.
  if (Date.now() - last < 30_000) return
  sessionStorage.setItem('nexus-reload', String(Date.now()))
  location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
