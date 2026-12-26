import { useEffect, useEffectEvent } from 'react'

const INTERVAL_MS = 60_000

/**
 * Calls refresh on a schedule while the page is visible, and once on return after a long absence.
 * `loadedAt` is when the data was last loaded: a page that opens with old data refreshes at once.
 */
export function useAutoRefresh(refresh: () => Promise<unknown>, loadedAt: number | null = null) {
  const onRefresh = useEffectEvent(refresh)
  const getLoadedAt = useEffectEvent(() => loadedAt)
  useEffect(() => {
    let startedAt = getLoadedAt() ?? Date.now()
    let running = false
    const run = async () => {
      // A slow server must not collect overlapping requests.
      if (running || document.hidden) return
      running = true
      startedAt = Date.now()
      try {
        await onRefresh()
      } finally {
        running = false
      }
    }
    const runIfOld = () => {
      if (Date.now() - startedAt >= INTERVAL_MS) void run()
    }
    runIfOld()
    const timer = setInterval(() => void run(), INTERVAL_MS)
    document.addEventListener('visibilitychange', runIfOld)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', runIfOld)
    }
  }, [])
}
