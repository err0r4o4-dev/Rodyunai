import { createContext, use } from 'react'
import type { Location, Vehicle, VehicleInput } from '../types'

export type VehicleItem = Vehicle & {
  latest: Location | null
  /** The location failed to load and no earlier one is known, so null does not mean "never seen". */
  latestUnknown?: boolean
}

export type VehiclesState = {
  /** null until the first load succeeds. Kept when a later refresh fails. */
  vehicles: VehicleItem[] | null
  loading: boolean
  /** True as well when only the location of some vehicles failed to load. */
  failed: boolean
  /** When everything was last loaded, or null for never in this session. */
  loadedAt: number | null
  selectedId: string | null
  select: (id: string) => void
  /** Resolves to true when fresh data was loaded. */
  refresh: () => Promise<boolean>
  /** Like refresh, but without the loading state. Does nothing while a load is running. */
  refreshQuietly: () => Promise<boolean>
  save: (input: VehicleInput, id?: string) => Promise<void>
  remove: (id: string) => Promise<void>
}

export const VehiclesContext = createContext<VehiclesState | null>(null)

export function useVehicles(): VehiclesState {
  const state = use(VehiclesContext)
  if (!state) throw new Error('VehiclesContext is missing')
  return state
}
