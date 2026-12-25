import type { Map as LeafletMap } from 'leaflet'
import type { Location } from '../../shared/types'

/** Centers above the pin so the popup has room, also on short mobile maps. */
export function centerOn(map: LeafletMap, location: Location, zoom: number, animate: boolean) {
  const offset = Math.max(0, Math.min(130, map.getSize().y / 2 - 50))
  const point = map.project([location.lat, location.lng], zoom).subtract([0, offset])
  map.setView(map.unproject(point, zoom), zoom, { animate })
}
