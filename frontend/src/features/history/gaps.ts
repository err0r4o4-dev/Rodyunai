import { durationText } from '../../shared/lib/time'
import type { Location } from '../../shared/types'
import { LOOKBACK_DAYS } from './useHistory'

/**
 * A guess, because the tag cannot say that it was off: no iPhone passing by for this long
 * looks the same. Shorter gaps are common for a parked vehicle.
 */
const LONG_GAP_MS = 6 * 60 * 60_000

/**
 * Returns a label by location id for every first point after a long gap. Locations are newest
 * first. `earlier` is the last point before them, null when there is none, and undefined when unknown.
 */
export function returnLabels(locations: Location[], earlier: Location | null | undefined) {
  const labels = new Map<string, string>()
  locations.forEach((item, i) => {
    const previous = i === locations.length - 1 ? earlier : locations[i + 1]
    if (previous === null) labels.set(item.id, `จุดแรกในรอบกว่า ${LOOKBACK_DAYS} วัน`)
    if (!previous) return
    const gap = Date.parse(item.seenAt) - Date.parse(previous.seenAt)
    if (gap >= LONG_GAP_MS) labels.set(item.id, `พบอีกครั้งหลังหายไป ${durationText(gap)}`)
  })
  return labels
}
