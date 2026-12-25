import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpClient, NoServerError } from './http'

const BASE = 'http://server.test'
const fetchMock = vi.fn<typeof fetch>()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const request = () => {
  const [url, init] = fetchMock.mock.calls[0]!
  return { url, method: init?.method ?? 'GET', body: init?.body }
}
const input = { name: 'เวสป้า', type: 'motorcycle', color: '#2ACFB4' } as const

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('http client', () => {
  const api = createHttpClient(() => BASE)

  it('lists vehicles', async () => {
    fetchMock.mockResolvedValue(json([{ id: 'a', ...input }]))
    expect(await api.listVehicles()).toEqual([{ id: 'a', ...input }])
    expect(request()).toEqual({ url: `${BASE}/api/vehicles`, method: 'GET', body: undefined })
  })

  it('creates a vehicle', async () => {
    fetchMock.mockResolvedValue(json({ id: 'a', ...input }, 201))
    expect(await api.createVehicle(input)).toEqual({ id: 'a', ...input })
    expect(request()).toEqual({
      url: `${BASE}/api/vehicles`,
      method: 'POST',
      body: JSON.stringify(input),
    })
  })

  it('updates a vehicle', async () => {
    fetchMock.mockResolvedValue(json({ id: 'a', ...input }))
    await api.updateVehicle('a', { name: 'ใหม่' })
    expect(request()).toEqual({
      url: `${BASE}/api/vehicles/a`,
      method: 'PATCH',
      body: JSON.stringify({ name: 'ใหม่' }),
    })
  })

  it('deletes a vehicle from a response without a body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(api.deleteVehicle('a')).resolves.toBeUndefined()
    expect(request()).toMatchObject({ url: `${BASE}/api/vehicles/a`, method: 'DELETE' })
  })

  it('accepts a delete when another device already deleted the vehicle', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'not_found', message: '' } }, 404))
    await expect(api.deleteVehicle('a')).resolves.toBeUndefined()
  })

  it('returns null for a vehicle that has never been seen', async () => {
    fetchMock.mockResolvedValue(json(null))
    expect(await api.getLatest('a')).toBeNull()
    expect(request().url).toBe(`${BASE}/api/vehicles/a/latest`)
  })

  it('sends the history range', async () => {
    fetchMock.mockResolvedValue(json([]))
    await api.getHistory('a', '2026-01-01T17:00:00.000Z', '2026-01-02T17:00:00.000Z')
    const url = new URL(String(request().url))
    expect(url.pathname).toBe('/api/vehicles/a/history')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: '2026-01-01T17:00:00.000Z',
      to: '2026-01-02T17:00:00.000Z',
    })
  })

  it.each([400, 403, 404, 500])('rejects status %i', async (status) => {
    fetchMock.mockResolvedValue(json({ error: { code: 'x', message: 'x' } }, status))
    await expect(api.listVehicles()).rejects.toThrow()
  })

  it('checks the given server, not the saved one', async () => {
    fetchMock.mockResolvedValue(json({ status: 'ok', collectorLastSuccessAt: null }))
    await api.checkHealth('http://other.test')
    expect(request().url).toBe('http://other.test/api/health')
    expect(fetchMock.mock.calls[0]![1]?.credentials).toBe('omit')
  })

  it.each(['<!doctype html>', '{}', 'null'])('rejects a server that is not ours: %s', async (body) => {
    fetchMock.mockResolvedValue(new Response(body))
    await expect(api.checkHealth(BASE)).rejects.toThrow()
  })

  it('sends the session cookie, and reports when it is refused', async () => {
    const refused = vi.fn()
    const stop = api.onUnauthorized(refused)
    fetchMock.mockImplementation(() => Promise.resolve(json({}, 401)))
    await expect(api.listVehicles()).rejects.toThrow()
    expect(fetchMock.mock.calls[0]![1]?.credentials).toBe('include')
    expect(refused).toHaveBeenCalledTimes(1)
    // A wrong code does not end a session.
    await expect(api.login('wrong')).rejects.toMatchObject({ status: 401 })
    stop()
    await expect(api.listVehicles()).rejects.toThrow()
    expect(refused).toHaveBeenCalledTimes(1)
  })

  it('ignores a refusal of a request sent before the latest login', async () => {
    const refused = vi.fn()
    api.onUnauthorized(refused)
    let answer: (response: Response) => void = () => {}
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const old = api.listVehicles()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await api.login('made-up')
    answer(json({}, 401))
    await expect(old).rejects.toThrow()
    expect(refused).not.toHaveBeenCalled()
  })

  it('ignores a refusal from a server that is no longer used', async () => {
    let server = BASE
    const moving = createHttpClient(() => server)
    const refused = vi.fn()
    moving.onUnauthorized(refused)
    let answer: (response: Response) => void = () => {}
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const old = moving.listVehicles()
    server = 'http://other.test'
    answer(json({}, 401))
    await expect(old).rejects.toThrow()
    expect(refused).not.toHaveBeenCalled()
  })

  it('logs in and out', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    await api.login('made-up')
    expect(request()).toEqual({
      url: `${BASE}/api/login`,
      method: 'POST',
      body: JSON.stringify({ code: 'made-up' }),
    })
    fetchMock.mockClear()
    await api.logout()
    expect(request()).toMatchObject({ url: `${BASE}/api/logout`, method: 'POST' })
  })

  it('rejects a session answer from another website', async () => {
    fetchMock.mockResolvedValue(json({}))
    await expect(api.getRole()).rejects.toThrow()
  })

  it.each(['owner', 'viewer', null])('reads the role %s', async (role) => {
    fetchMock.mockResolvedValue(json({ role }))
    expect(await api.getRole()).toBe(role)
  })

  it('manages the code of a vehicle', async () => {
    const url = `${BASE}/api/vehicles/a/access-code`
    fetchMock.mockResolvedValueOnce(json({ createdAt: null }))
    expect(await api.getAccessCode('a')).toBeNull()
    expect(request()).toMatchObject({ url, method: 'GET' })
    fetchMock.mockClear()
    fetchMock.mockResolvedValueOnce(json({ code: 'made-up' }, 201))
    expect(await api.createAccessCode('a')).toBe('made-up')
    expect(request()).toMatchObject({ url, method: 'POST' })
    fetchMock.mockClear()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await api.deleteAccessCode('a')
    expect(request()).toMatchObject({ url, method: 'DELETE' })
  })

  it('does not send a request before a server is set', async () => {
    await expect(createHttpClient(() => null).listVehicles()).rejects.toBeInstanceOf(NoServerError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
