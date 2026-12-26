import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import type { ApiClient } from '../../shared/api/client'
import { useApi } from '../../shared/api/context'
import type { Location } from '../../shared/types'

type Result = { key: string; locations: Location[] | null; failed: boolean; refreshes: number }
export type HistoryQuery = { vehicleId: string; from: string; to: string }

/** How far before the range to look for the previous point. */
export const LOOKBACK_DAYS = 7
/** The server deletes older history (decision D6), so finding nothing there proves nothing. */
const RETENTION_DAYS = 30
const DAY_MS = 24 * 60 * 60_000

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
      (locations) => active && setResult({ key, locations, failed: false, refreshes: 0 }),
      () => active && setResult({ key, locations: null, failed: true, refreshes: 0 }),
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
        refreshes: current.refreshes + 1,
      }))
    } catch {
      update((current) => ({ ...current, failed: true }))
    }
  }, [api, key, vehicleId, from, to])

  const settled = result?.key === key
  return {
    locations: settled ? result.locations : null,
    failed: settled && result.failed,
    /** Grows with every refresh, also when it brings the same points. */
    refreshes: settled ? result.refreshes : 0,
    refreshQuietly,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  }
}

const isoTime = (ms: number) => new Date(ms).toISOString()

/**
 * The last point before `from`, or null when it is more than LOOKBACK_DAYS older, or undefined
 * when there is no sign of one. `known` is the answer of an earlier call for the same query.
 */
async function findEarlier(api: ApiClient, vehicleId: string, from: string, known: Location | null | undefined) {
  const end = Date.parse(from)
  const start = end - LOOKBACK_DAYS * DAY_MS
  const newest = async (after: number, before: number) =>
    (await api.getHistory(vehicleId, isoTime(after), isoTime(before)))[0]
  // Once a point is known, only a late report for the time after it can change the answer.
  const found = await newest(known ? Date.parse(known.seenAt) : start, end)
  if (found || known !== undefined) return found ?? known
  const oldestKept = Date.now() - RETENTION_DAYS * DAY_MS
  return start > oldestKept && (await newest(oldestKept, start)) ? null : undefined
}

/**
 * The last point before the range: null when there is none in LOOKBACK_DAYS but an older one, and
 * undefined while it is unknown or when nothing older is stored. It loads after the points, and
 * again with every refresh, because reports can arrive late. A failure stays silent, because the
 * points are complete without it.
 */
export function useEarlierPoint(query: HistoryQuery | null, locations: Location[] | null, refreshes: number) {
  const api = useApi()
  const [result, setResult] = useState<{ key: string; point: Location | null | undefined } | null>(null)
  const { vehicleId, from } = query ?? {}
  const key = [vehicleId, from].join('|')
  const known = result?.key === key ? result.point : undefined
  const getKnown = useEffectEvent(() => known)

  useEffect(() => {
    if (!vehicleId || !from || !locations?.length) return
    let active = true
    findEarlier(api, vehicleId, from, getKnown()).then(
      (point) => active && setResult({ key, point }),
      () => {},
    )
    return () => {
      active = false
    }
  }, [api, key, vehicleId, from, locations, refreshes])

  return known
}
