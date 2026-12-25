import type { Location, Vehicle, VehicleInput } from '../types'

/** The owner may do everything. A viewer sees one vehicle. */
export type Role = 'owner' | 'viewer'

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
  /** null without a valid session. */
  getRole(): Promise<Role | null>
  /** Takes the owner's code or the code of a vehicle. Rejects with status 401 for a wrong one. */
  login(code: string): Promise<void>
  logout(): Promise<void>
  /** When the code of this vehicle was made, or null when it has none. */
  getAccessCode(vehicleId: string): Promise<string | null>
  /** Replaces the code of this vehicle. The new one cannot be read again later. */
  createAccessCode(vehicleId: string): Promise<string>
  deleteAccessCode(vehicleId: string): Promise<void>
  /** Calls the listener when the server no longer accepts the session. Returns a stop function. */
  onUnauthorized(listener: () => void): () => void
}
