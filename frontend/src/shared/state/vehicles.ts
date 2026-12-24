import { createContext, use } from 'react'
import type { Location, Vehicle, VehicleInput } from '../types'

export type VehicleItem = Vehicle & { latest: Location | null }

export type VehiclesState = {
  /** null until the first load succeeds. Kept when a later refresh fails. */
  vehicles: VehicleItem[] | null
  loading: boolean
  failed: boolean
  /** True when the last load found no server set in Settings. */
  needsServer: boolean
  selectedId: string | null
  select: (id: string) => void
  /** Resolves to true when fresh data was loaded. */
  refresh: () => Promise<boolean>
  /** Forgets everything and loads again. Used after the server changes. */
  reset: () => void
  save: (input: VehicleInput, id?: string) => Promise<void>
  remove: (id: string) => Promise<void>
}

export const VehiclesContext = createContext<VehiclesState | null>(null)

export function useVehicles(): VehiclesState {
  const state = use(VehiclesContext)
  if (!state) throw new Error('VehiclesContext is missing')
  return state
}
