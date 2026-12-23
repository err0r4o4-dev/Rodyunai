import { divIcon } from 'leaflet'

const PIN_SHAPE = 'M16 2A13 13 0 0 0 3 15c0 10 13 23 13 23s13-13 13-23A13 13 0 0 0 16 2Z'
const PIN_SVG = `<svg viewBox="0 0 32 40" aria-hidden="true"><path class="pin-halo" d="${PIN_SHAPE}"/><path class="pin-body" d="${PIN_SHAPE}"/><circle class="pin-hole" cx="16" cy="15" r="4.5"/></svg>`
const POINT_HTML = '<span class="point"></span>'

/** Builds the element with DOM APIs so names and colors are never parsed as HTML. */
export function markerIcon(kind: 'pin' | 'point', color: string, label: string, selected: boolean) {
  const element = document.createElement('div')
  element.className = 'map-marker'
  element.dataset.kind = kind
  element.dataset.selected = String(selected)
  element.style.setProperty('--pin-color', color)
  element.style.height = '44px'
  element.innerHTML = kind === 'pin' ? PIN_SVG : POINT_HTML
  const name = document.createElement('span')
  name.className = 'sr-only'
  name.textContent = label
  element.append(name)
  return divIcon({
    html: element,
    className: '',
    iconSize: [44, 44],
    iconAnchor: kind === 'pin' ? [22, 41] : [22, 22],
  })
}
