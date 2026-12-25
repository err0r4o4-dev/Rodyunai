import { useSyncExternalStore } from 'react'
import { writeStorage } from './storage'

export type Theme = 'dark' | 'light'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
// theme.js sets the attribute before React starts.
const readTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

export function setTheme(next: Theme) {
  document.documentElement.dataset.theme = next
  writeStorage('rodyunai-theme', next)
  listeners.forEach((listener) => listener())
}

/** Shared by the sidebar and the Settings page, so both always show the same choice. */
export const useTheme = () => useSyncExternalStore(subscribe, readTheme)
