import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { SettingsPage } from '../features/settings/SettingsPage'
import { VehiclesPage } from '../features/vehicles/VehiclesPage'
import type { ApiClient } from '../shared/api/client'
import { ApiContext } from '../shared/api/context'
import { SessionProvider } from '../shared/state/SessionProvider'
import { VehiclesProvider } from '../shared/state/VehiclesProvider'
import { ToastProvider } from '../shared/ui/ToastProvider'
import { Layout } from './Layout'

// Leaflet is only needed on these two pages.
const MapPage = lazy(() => import('../features/map/MapPage'))
const HistoryPage = lazy(() => import('../features/history/HistoryPage'))

export function App({ api }: { api: ApiClient }) {
  return (
    <ApiContext value={api}>
      <ToastProvider>
        <SessionProvider>
          <VehiclesProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<MapPage />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="vehicles" element={<VehiclesPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </VehiclesProvider>
        </SessionProvider>
      </ToastProvider>
    </ApiContext>
  )
}
