import type { Location, Vehicle } from '../types'
import type { ApiClient, Role } from './client'
import { StatusError } from './http'

/**
 * Open the app with ?mock=<scenario> to see a state:
 * empty, error, refresh-error (only the first load works), save-error, slow,
 * viewer (one shared vehicle), signed-out ("wrong" is refused, "viewer" opens one vehicle,
 * and anything else is the owner's code)
 */
export type MockScenario = 'normal' | 'empty' | 'error' | 'refresh-error' | 'save-error' | 'slow' | 'signed-out' | 'viewer'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const VEHICLES: Vehicle[] = [
  { id: 'v1', name: 'มอเตอร์ไซค์', type: 'motorcycle', color: '#2ACFB4' },
  { id: 'v2', name: 'รถยนต์', type: 'car', color: '#F96D8B' },
  { id: 'v3', name: 'จักรยาน', type: 'bicycle', color: '#F6DC57' },
  { id: 'v4', name: 'รถกระบะ', type: 'other', color: '#6FA8FF' },
  { id: 'v5', name: 'รถคันใหม่', type: 'car', color: '#C08CFF' },
]

// Made-up coordinates. v5 is left out because it has never been seen.
const TRACKS: Record<string, { lat: number; lng: number; age: number; source: Location['source'] }> = {
  v1: { lat: 13.75, lng: 100.53, age: 12 * MINUTE, source: 'apple' },
  v2: { lat: 13.762, lng: 100.546, age: 28 * MINUTE, source: 'apple' },
  v3: { lat: 13.742, lng: 100.514, age: HOUR, source: 'google' },
  v4: { lat: 13.735, lng: 100.541, age: 30 * HOUR, source: 'google' },
}

function buildLocations(now: number): Location[] {
  return Object.entries(TRACKS).flatMap(([vehicleId, track]) =>
    Array.from({ length: 40 }, (_, i) => ({
      id: `${vehicleId}-${i}`,
      vehicleId,
      lat: track.lat + (i === 0 ? 0 : Math.sin(i * 1.7) * 0.012),
      lng: track.lng + (i === 0 ? 0 : Math.cos(i * 2.3) * 0.014),
      accuracyM: 35 + ((i * 37) % 90),
      seenAt: new Date(now - track.age - i * 4.3 * HOUR).toISOString(),
      source: track.source,
    })),
  )
}

export function createMockClient(scenario: MockScenario = 'normal', delayMs = 450): ApiClient {
  let vehicles = scenario === 'empty' ? [] : [...VEHICLES]
  let locations = buildLocations(Date.now())
  let nextId = 1
  let listCalls = 0
  let role: Role | null = scenario === 'signed-out' ? null : scenario === 'viewer' ? 'viewer' : 'owner'
  const codes = new Map<string, string>()

  const respond = async <T>(run: () => T, fails = scenario === 'error'): Promise<T> => {
    await new Promise((resolve) => setTimeout(resolve, scenario === 'slow' ? 5000 : delayMs))
    if (fails) throw new Error('Mock request failed')
    return run()
  }
  const saveFails = scenario === 'error' || scenario === 'save-error'

  return {
    listVehicles: () => {
      listCalls += 1
      // StrictMode mounts twice in development, so allow the first two calls.
      const fails = scenario === 'error' || (scenario === 'refresh-error' && listCalls > 2)
      return respond(() => (role === 'viewer' ? vehicles.slice(0, 1) : [...vehicles]), fails)
    },
    createVehicle: (input) =>
      respond(() => {
        const vehicle = { ...input, id: `new-${nextId++}` }
        vehicles = [...vehicles, vehicle]
        return vehicle
      }, saveFails),
    updateVehicle: (id, patch) =>
      respond(() => {
        const current = vehicles.find((vehicle) => vehicle.id === id)
        if (!current) throw new Error('Vehicle not found')
        const updated = { ...current, ...patch }
        vehicles = vehicles.map((vehicle) => (vehicle.id === id ? updated : vehicle))
        return updated
      }, saveFails),
    deleteVehicle: (id) =>
      respond(() => {
        vehicles = vehicles.filter((vehicle) => vehicle.id !== id)
        locations = locations.filter((location) => location.vehicleId !== id)
      }, saveFails),
    // Locations are built newest first.
    getLatest: (id) => respond(() => locations.find((l) => l.vehicleId === id) ?? null),
    getHistory: (id, from, to) =>
      respond(() =>
        locations.filter(
          (l) =>
            l.vehicleId === id &&
            new Date(l.seenAt) >= new Date(from) &&
            new Date(l.seenAt) < new Date(to),
        ),
      ),
    // Hosts ending in .invalid never exist, so they stand in for an unreachable server.
    checkHealth: (url) =>
      respond(() => undefined, scenario === 'error' || new URL(url).hostname.endsWith('.invalid')),
    getRole: () => Promise.resolve(role),
    login: (code) =>
      respond(() => {
        if (code === 'wrong') throw new StatusError(401)
        role = code === 'viewer' ? 'viewer' : 'owner'
      }, false),
    logout: () =>
      respond(() => {
        role = null
      }, saveFails),
    getAccessCode: (id) => respond(() => codes.get(id) ?? null),
    createAccessCode: (id) =>
      respond(() => {
        codes.set(id, new Date().toISOString())
        return 'MADE-UPC0-DEF0-RT35'
      }, saveFails),
    deleteAccessCode: (id) =>
      respond(() => {
        codes.delete(id)
      }, saveFails),
    onUnauthorized: () => () => {},
  }
}
