import { Navigation, X } from 'lucide-react'
import type { Map as LeafletMap } from 'leaflet'
import { useLayoutEffect, useMemo, useRef, type Ref } from 'react'
import { Circle, Marker, Popup, useMap, useMapEvents } from 'react-leaflet'
import { markerIcon } from '../../shared/lib/marker'
import { formatFull, isOld, relativeTime } from '../../shared/lib/time'
import { accuracyText, sourceText } from '../../shared/lib/vehicle'
import type { VehicleItem } from '../../shared/state/vehicles'
import type { Location } from '../../shared/types'
import { BaseMap } from '../../shared/ui/BaseMap'
import { Button, ICON_BUTTON } from '../../shared/ui/Button'
import { OldDataWarning } from '../../shared/ui/states'
import { VehicleIcon } from '../../shared/ui/VehicleIcon'
import { centerOn } from './view'

// Used only when no vehicle has a location yet.
const DEFAULT_CENTER: [number, number] = [13.75, 100.53]
const OVERVIEW_ZOOM = 14

type LocatedItem = VehicleItem & { latest: Location }
const hasLocation = (item: VehicleItem): item is LocatedItem => item.latest !== null

type Props = {
  ref: Ref<LeafletMap>
  vehicles: VehicleItem[]
  selected: VehicleItem | undefined
  now: number
  popupOpen: boolean
  onSelect: (id: string) => void
  onClosePopup: () => void
  onNavigate: (item: VehicleItem) => void
}

export function VehicleMap(props: Props) {
  const { ref, vehicles, selected, popupOpen, onSelect, onClosePopup } = props

  return (
    <BaseMap ref={ref} label="แผนที่ตำแหน่งที่พบล่าสุด" center={DEFAULT_CENTER} zoom={OVERVIEW_ZOOM}>
      <FirstView vehicles={vehicles} selected={selected} />
      <CloseOnMapClick onClose={onClosePopup} />
      {vehicles.filter(hasLocation).map((item) => (
        <Pin key={item.id} item={item} selected={item.id === selected?.id} onSelect={onSelect} />
      ))}
      {selected && hasLocation(selected) && (
        <>
          <Circle
            key={selected.color}
            center={[selected.latest.lat, selected.latest.lng]}
            radius={selected.latest.accuracyM}
            interactive={false}
            pathOptions={{ color: selected.color, weight: 2, fillOpacity: 0.25 }}
          />
          {popupOpen && <VehiclePopup {...props} item={selected} />}
        </>
      )}
    </BaseMap>
  )
}

/** Shows the selected vehicle when the map opens, or when its first location arrives later. */
function FirstView({ vehicles, selected }: Pick<Props, 'vehicles' | 'selected'>) {
  const map = useMap()
  const before = useRef<{ map: LeafletMap; vehicles: VehicleItem[] }>(null)
  useLayoutEffect(() => {
    const old = before.current
    before.current = { map, vehicles }
    if (!selected?.latest) return
    // Later locations, and vehicles chosen from the list, must not move the map from here.
    const wasKnown = old?.map === map && old.vehicles.some((item) => item.id === selected.id && item.latest)
    if (!wasKnown) centerOn(map, selected.latest, OVERVIEW_ZOOM, false)
  }, [map, vehicles, selected])
  return null
}

function CloseOnMapClick({ onClose }: { onClose: () => void }) {
  useMapEvents({
    click: onClose,
    keydown: ({ originalEvent }) => {
      if (originalEvent.key === 'Escape') onClose()
    },
  })
  return null
}

type PinProps = { item: LocatedItem; selected: boolean; onSelect: (id: string) => void }

function Pin({ item, selected, onSelect }: PinProps) {
  const icon = useMemo(
    () => markerIcon('pin', item.color, item.name, selected),
    [item.color, item.name, selected],
  )
  return (
    <Marker
      position={[item.latest.lat, item.latest.lng]}
      icon={icon}
      zIndexOffset={selected ? 1000 : 0}
      eventHandlers={{ click: () => onSelect(item.id) }}
    />
  )
}

const POPUP_OFFSET: [number, number] = [0, -40]

function VehiclePopup({ item, now, onClosePopup, onNavigate }: Props & { item: LocatedItem }) {
  const map = useMap()
  const { latest } = item
  // react-leaflet reopens the popup when this array changes identity, which drops keyboard focus.
  const position = useMemo<[number, number]>(() => [latest.lat, latest.lng], [latest.lat, latest.lng])
  const close = () => {
    onClosePopup()
    map.getContainer().focus({ preventScroll: true })
  }
  return (
    // Leaflet's own close paths are off so React state stays the only source of truth.
    <Popup
      key={item.id}
      position={position}
      offset={POPUP_OFFSET}
      minWidth={210}
      maxWidth={230}
      autoPan={false}
      closeButton={false}
      closeOnClick={false}
      closeOnEscapeKey={false}
      autoClose={false}
    >
      <div className="mb-1 flex items-center gap-2">
        <VehicleIcon type={item.type} className="size-5 shrink-0" />
        <h3 className="flex-1 text-base font-semibold wrap-anywhere">{item.name}</h3>
        <Button variant="ghost" className={`-mr-2 ${ICON_BUTTON}`} aria-label="ปิด" onClick={close}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
      <p className="font-semibold">พบล่าสุดเมื่อ {relativeTime(latest.seenAt, now)}</p>
      <p className="text-ink-muted">{formatFull(latest.seenAt)}</p>
      <p className="text-ink-muted">{accuracyText(latest)}</p>
      <p className="text-ink-muted">{sourceText(latest)}</p>
      {isOld(latest.seenAt, now) && <OldDataWarning />}
      <Button className="mt-3 w-full" onClick={() => onNavigate(item)}>
        <Navigation aria-hidden className="size-4" />
        นำทาง
      </Button>
    </Popup>
  )
}
