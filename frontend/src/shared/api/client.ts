import type { Location, Vehicle, VehicleInput } from '../types'

export type Session = { authenticated: boolean; googleEnabled: boolean }

/** Every page loads data through this contract. It mirrors the API table in PLANS.md. */
export interface ApiClient {
  listVehicles(): Promise<Vehicle[]>
  createVehicle(input: VehicleInput): Promise<Vehicle>
  updateVehicle(id: string, patch: Partial<VehicleInput>): Promise<Vehicle>
  deleteVehicle(id: string): Promise<void>
  /** null when the vehicle has never been seen. */
  getLatest(vehicleId: string): Promise<Location | null>
  /** from <= seenAt < to, newest first. */
  getHistory(vehicleId: string, from: string, to: string): Promise<Location[]>
  /** Resolves when the server at this URL is healthy. */
  checkHealth(serverUrl: string): Promise<void>
  getSession(): Promise<Session>
  /** Rejects with status 401 for a wrong password and 429 after too many attempts. */
  login(password: string): Promise<void>
  logout(): Promise<void>
  /** The browser must open this address itself, because Google shows its own page. */
  googleLoginUrl(): string
  /** Calls the listener when the server no longer accepts the session. Returns a stop function. */
  onUnauthorized(listener: () => void): () => void
}
