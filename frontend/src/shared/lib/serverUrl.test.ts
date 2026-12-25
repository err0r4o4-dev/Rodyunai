import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readServerUrl, writeServerUrl } from './serverUrl'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllEnvs())

it('has no server when none was built in or saved', () => {
  vi.stubEnv('VITE_API_URL', '')
  expect(readServerUrl()).toBeNull()
})

it('starts with the built-in server, and prefers the one from Settings', () => {
  vi.stubEnv('VITE_API_URL', 'https://api.test')
  expect(readServerUrl()).toBe('https://api.test')
  writeServerUrl('https://home.test')
  expect(readServerUrl()).toBe('https://home.test')
})

it('does not pin the built-in server, so a later address of it still applies', () => {
  vi.stubEnv('VITE_API_URL', 'https://api.test')
  writeServerUrl('https://home.test')
  writeServerUrl('https://api.test')
  vi.stubEnv('VITE_API_URL', 'https://new-api.test')
  expect(readServerUrl()).toBe('https://new-api.test')
})
