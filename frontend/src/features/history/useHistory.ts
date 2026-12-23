import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../../shared/api/context'
import type { Location } from '../../shared/types'

type Result = { key: string; locations: Location[] | null }
export type HistoryQuery = { vehicleId: string; from: string; to: string }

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
      (locations) => active && setResult({ key, locations }),
      () => active && setResult({ key, locations: null }),
    )
    return () => {
      active = false
    }
  }, [api, key, vehicleId, from, to])

  const settled = result?.key === key
  return {
    locations: settled ? result.locations : null,
    failed: settled && result.locations === null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  }
}
