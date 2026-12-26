import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import './index.css'
import { createHttpClient } from './shared/api/http'
import type { MockScenario } from './shared/api/mock'
import { reloadOnce } from './shared/lib/reloadOnce'

// A page that stayed open during a release asks for files that no longer exist.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce(() => location.reload())) event.preventDefault()
})

// Set when the website is built for the internet. The default is the API on this computer.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8081'

// Made-up locations are only for development. A production build always uses the real API.
const scenario = import.meta.env.DEV ? new URLSearchParams(location.search).get('mock') : null
const api =
  scenario === null
    ? createHttpClient(API_URL)
    : (await import('./shared/api/mock')).createMockClient(scenario as MockScenario)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App api={api} />
    </BrowserRouter>
  </StrictMode>,
)
