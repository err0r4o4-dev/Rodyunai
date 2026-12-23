import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import './index.css'
import { createMockClient, type MockScenario } from './shared/api/mock'

// Phase 1 always uses mock data. Phase 5 replaces this client with the real API.
const scenario = (new URLSearchParams(location.search).get('mock') ?? 'normal') as MockScenario

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App api={createMockClient(scenario)} />
    </BrowserRouter>
  </StrictMode>,
)
