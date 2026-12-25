import { readStorage, writeStorage } from './storage'

const KEY = 'rodyunai-server-url'

/** The RodYuNai server chosen in Settings, or the one set at build time, or null without either. */
export const readServerUrl = (): string | null => readStorage(KEY) || import.meta.env.VITE_API_URL || null
/** The built-in server is not saved, so that a later version can move it. */
export const writeServerUrl = (url: string) => writeStorage(KEY, url === import.meta.env.VITE_API_URL ? '' : url)
