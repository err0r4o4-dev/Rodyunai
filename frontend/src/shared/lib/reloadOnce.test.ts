import { beforeEach, expect, it, vi } from 'vitest'
import { reloadOnce } from './reloadOnce'

beforeEach(() => sessionStorage.clear())

it('reloads for a missing file, but not again and again', () => {
  const reload = vi.fn()
  expect(reloadOnce(reload, 1_000_000)).toBe(true)
  expect(reloadOnce(reload, 1_005_000)).toBe(false)
  expect(reload).toHaveBeenCalledTimes(1)
  // A later release is a new reason to reload.
  expect(reloadOnce(reload, 1_100_000)).toBe(true)
  expect(reload).toHaveBeenCalledTimes(2)
})

it('does not reload when the browser cannot remember that it did', () => {
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const reload = vi.fn()
  expect(reloadOnce(reload, 1_000_000)).toBe(false)
  expect(reload).not.toHaveBeenCalled()
  blocked.mockRestore()
})
