import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import './index.css'
import { createHttpClient } from './shared/api/http'
import type { MockScenario } from './shared/api/mock'
import { reloadOnce } from './shared/lib/reloadOnce'
import { readServerUrl } from './shared/lib/serverUrl'

// A page that stayed open during a release asks for files that no longer exist.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce(() => location.reload())) event.preventDefault()
})

// Made-up locations are only for development. A production build always uses the real API.
const scenario = import.meta.env.DEV ? new URLSearchParams(location.search).get('mock') : null
const api =
  scenario === null
    ? createHttpClient(readServerUrl)
    : (await import('./shared/api/mock')).createMockClient(scenario as MockScenario)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App api={api} />
    </BrowserRouter>
  </StrictMode>,
)
