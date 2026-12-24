import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../../shared/api/context'
import type { Location } from '../../shared/types'

type Result = { key: string; locations: Location[] | null; failed: boolean }
export type HistoryQuery = { vehicleId: string; from: string; to: string }

const sameIds = (a: Location[], b: Location[]) =>
  a.length === b.length && a.every((item, i) => item.id === b[i]!.id)

/** A null query means there is nothing valid to load. */
export function useHistory(query: HistoryQuery | null) {
  const api = useApi()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const { vehicleId, from, to } = query ?? {}
  const key = [vehicleId, from, to, attempt].join('|')

  useEffect(() => {
    if (!vehicleId || !from || !to) return
    // A slow response for a previous selection must not replace the current one.
    let active = true
    api.getHistory(vehicleId, from, to).then(
      (locations) => active && setResult({ key, locations, failed: false }),
      () => active && setResult({ key, locations: null, failed: true }),
    )
    return () => {
      active = false
    }
  }, [api, key, vehicleId, from, to])

  /** Loads the same query again and keeps the current points on screen, even when it fails. */
  const refreshQuietly = useCallback(async () => {
    if (!vehicleId || !from || !to) return
    const update = (change: (current: Result) => Result) =>
      setResult((current) => (current?.key === key ? change(current) : current))
    try {
      const locations = await api.getHistory(vehicleId, from, to)
      update((current) => ({
        key,
        locations: current.locations && sameIds(current.locations, locations) ? current.locations : locations,
        failed: false,
      }))
    } catch {
      update((current) => ({ ...current, failed: true }))
    }
  }, [api, key, vehicleId, from, to])

  const settled = result?.key === key
  return {
    locations: settled ? result.locations : null,
    failed: settled && result.failed,
    refreshQuietly,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  }
}
