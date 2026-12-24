import type { ApiClient } from './client'

const TIMEOUT_MS = 15_000

/** No server has been set yet, so there is nowhere to send the request. */
export class NoServerError extends Error {}

class StatusError extends Error {
  constructor(readonly status: number) {
    super(`The server answered with status ${status}`)
  }
}

/** The URL is read for every request, so a change in Settings applies at once. */
export function createHttpClient(serverUrl: () => string | null): ApiClient {
  const send = async (path: string, method = 'GET', body?: unknown, base = serverUrl()) => {
    if (!base) throw new NoServerError('No server is set')
    const response = await fetch(`${base}/api${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      }),
    })
    if (!response.ok) throw new StatusError(response.status)
    return response.status === 204 ? undefined : response.json()
  }
  const vehicle = (id: string) => `/vehicles/${encodeURIComponent(id)}`

  return {
    listVehicles: () => send('/vehicles'),
    createVehicle: (input) => send('/vehicles', 'POST', input),
    updateVehicle: (id, patch) => send(vehicle(id), 'PATCH', patch),
    deleteVehicle: async (id) => {
      try {
        await send(vehicle(id), 'DELETE')
      } catch (error) {
        // Another device may have deleted it already, which is the wanted result.
        if (!(error instanceof StatusError && error.status === 404)) throw error
      }
    },
    getLatest: (id) => send(`${vehicle(id)}/latest`),
    getHistory: (id, from, to) => send(`${vehicle(id)}/history?${new URLSearchParams({ from, to })}`),
    checkHealth: async (url) => {
      const health = await send('/health', 'GET', undefined, url)
      // Another website can also answer with 200.
      if (health?.status !== 'ok') throw new Error('Not a RodYuNai server')
    },
  }
}
