import { useEffect, useEffectEvent } from 'react'

/** Calls refresh on a schedule while the page is visible, and once on return after a long absence. */
export function useAutoRefresh(refresh: () => Promise<unknown>, intervalMs = 60_000) {
  const onRefresh = useEffectEvent(refresh)
  useEffect(() => {
    let startedAt = Date.now()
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
    const onVisible = () => {
      if (Date.now() - startedAt >= intervalMs) void run()
    }
    const timer = setInterval(() => void run(), intervalMs)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [intervalMs])
}
