import { useEffect, useEffectEvent, useMemo } from 'react'
import { Marker, Polyline, useMap } from 'react-leaflet'
import { markerIcon } from '../../shared/lib/marker'
import { prefersReducedMotion } from '../../shared/lib/motion'
import { formatFull } from '../../shared/lib/time'
import type { Location } from '../../shared/types'
import { BaseMap } from '../../shared/ui/BaseMap'

type Props = {
  locations: Location[]
  color: string
  selectedId: string | null
  onSelect: (id: string) => void
}

export function HistoryMap({ locations, color, selectedId, onSelect }: Props) {
  const newest = locations[0]!
  return (
    <div className="card flex min-h-96 flex-col overflow-hidden lg:min-h-0">
      <div className="min-h-0 flex-1">
        <BaseMap label="แผนที่ประวัติ" center={[newest.lat, newest.lng]} zoom={14}>
          <FitView locations={locations} selectedId={selectedId} />
          {/* The dark line underneath keeps the dashes visible on light tiles. */}
          <Polyline
            positions={locations.map((item) => [item.lat, item.lng])}
            interactive={false}
            pathOptions={{ className: 'history-line-outline', weight: 6, dashArray: '8 10' }}
          />
          <Polyline
            positions={locations.map((item) => [item.lat, item.lng])}
            interactive={false}
            pathOptions={{ color, weight: 3, dashArray: '8 10' }}
          />
          {locations.map((item) => (
            <Point
              key={item.id}
              item={item}
              color={color}
              selected={item.id === selectedId}
              onSelect={onSelect}
            />
          ))}
        </BaseMap>
      </div>
      {locations.length > 1 && (
        <p className="border-t border-line p-3 text-sm text-ink-muted">
          เส้นประเชื่อมจุดตามเวลา ไม่ใช่เส้นทางจริง
        </p>
      )}
    </div>
  )
}

function FitView({ locations, selectedId }: Pick<Props, 'locations' | 'selectedId'>) {
  const map = useMap()
  const fitAll = useEffectEvent(() => {
    map.fitBounds(
      locations.map((item) => [item.lat, item.lng]),
      { padding: [32, 32], maxZoom: 16, animate: false },
    )
  })
  const showPoint = useEffectEvent((id: string | null) => {
    const point = locations.find((item) => item.id === id)
    if (point) map.panInside([point.lat, point.lng], { padding: [48, 48], animate: !prefersReducedMotion() })
  })
  // A new vehicle or range mounts a new map. Points added by an automatic refresh must not move it.
  useEffect(() => fitAll(), [])
  useEffect(() => showPoint(selectedId), [selectedId])
  return null
}

type PointProps = { item: Location; color: string; selected: boolean; onSelect: (id: string) => void }

function Point({ item, color, selected, onSelect }: PointProps) {
  const icon = useMemo(
    () => markerIcon('point', color, formatFull(item.seenAt), selected),
    [color, item.seenAt, selected],
  )
  return (
    <Marker
      position={[item.lat, item.lng]}
      icon={icon}
      // The list next to the map offers the same points to keyboard users.
      keyboard={false}
      zIndexOffset={selected ? 1000 : 0}
      eventHandlers={{ click: () => onSelect(item.id) }}
    />
  )
}
