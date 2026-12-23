import type { Location, Vehicle, VehicleInput } from '../types'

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
}
