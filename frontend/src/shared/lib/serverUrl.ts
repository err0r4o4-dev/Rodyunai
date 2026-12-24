import { readStorage, writeStorage } from './storage'

const KEY = 'rodyunai-server-url'

/** The RodYuNai server chosen in Settings, or null before one is set. */
export const readServerUrl = () => readStorage(KEY)
export const writeServerUrl = (url: string) => writeStorage(KEY, url)
