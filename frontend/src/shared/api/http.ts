import type { ApiClient, Role } from './client'

const TIMEOUT_MS = 15_000

export class StatusError extends Error {
  constructor(readonly status: number) {
    super(`The server answered with status ${status}`)
  }
}

export function createHttpClient(serverUrl: string): ApiClient {
  const listeners = new Set<() => void>()
  // Counts logins, so a late refusal of an older session does not end the new one.
  let logins = 0

  const request = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${serverUrl}/api${path}`, {
      method,
      credentials: 'include',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      }),
    })
    if (!response.ok) throw new StatusError(response.status)
    return response.status === 204 ? undefined : response.json()
  }

  /** For everything that needs a session. */
  const send = async (path: string, method?: string, body?: unknown) => {
    const login = logins
    try {
      return await request(path, method, body)
    } catch (error) {
      const refused = error instanceof StatusError && error.status === 401
      if (refused && login === logins) listeners.forEach((listener) => listener())
      throw error
    }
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
    getRole: async () => {
      const role: unknown = (await request('/session'))?.role
      if (role !== null && role !== 'owner' && role !== 'viewer') throw new Error('Not a RodYuNai server')
      return role satisfies Role | null
    },
    login: async (code) => {
      await request('/login', 'POST', { code })
      logins += 1
    },
    logout: () => request('/logout', 'POST'),
    getAccessCode: async (id) => (await send(`${vehicle(id)}/access-code`)).createdAt,
    createAccessCode: async (id) => (await send(`${vehicle(id)}/access-code`, 'POST')).code,
    deleteAccessCode: (id) => send(`${vehicle(id)}/access-code`, 'DELETE'),
    onUnauthorized: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
