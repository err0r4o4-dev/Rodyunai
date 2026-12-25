const KEY = 'rodyunai-reloaded-at'
const PAUSE_MS = 30_000

/** Reloads the page unless it just did, so a file that stays missing cannot cause a loop. */
export function reloadOnce(reload: () => void, now = Date.now()): boolean {
  try {
    if (now - Number(sessionStorage.getItem(KEY)) < PAUSE_MS) return false
    sessionStorage.setItem(KEY, String(now))
  } catch {
    return false // without memory it could reload forever
  }
  reload()
  return true
}
