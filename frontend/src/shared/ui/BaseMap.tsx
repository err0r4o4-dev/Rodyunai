import type { LatLngExpression, Map as LeafletMap } from 'leaflet'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { MapContainer, TileLayer, useMap, ZoomControl } from 'react-leaflet'
import { prefersReducedMotion } from '../lib/motion'
import { ErrorNotice } from './states'

const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>'

// The free tile server may block heavy use, so repeated retries wait longer each time.
const RETRY_WAIT_MS = 15_000
const MAX_RETRY_WAIT_MS = 300_000

function KeepSize() {
  const map = useMap()
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])
  return null
}

function Tiles({ onResult }: { onResult: (failed: boolean) => void }) {
  const count = useRef({ loaded: 0, failed: 0 })
  return (
    <TileLayer
      url={TILE_URL}
      attribution={ATTRIBUTION}
      maxZoom={19}
      // Skips tiles that would only flash by while the map moves.
      updateWhenIdle
      updateWhenZooming={false}
      className="map-tiles"
      eventHandlers={{
        tileload: () => void (count.current.loaded += 1),
        tileerror: () => void (count.current.failed += 1),
        // Fires when every requested tile has either loaded or failed.
        load: () => {
          onResult(count.current.failed > 0 && count.current.loaded === 0)
          count.current = { loaded: 0, failed: 0 }
        },
      }}
    />
  )
}

type Props = {
  label: string
  center: LatLngExpression
  zoom: number
  ref?: Ref<LeafletMap>
  children: ReactNode
}

export function BaseMap({ label, center, zoom, ref, children }: Props) {
  const [tilesFailed, setTilesFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [canRetry, setCanRetry] = useState(false)
  const [animate] = useState(() => !prefersReducedMotion())

  useEffect(() => {
    if (!tilesFailed) return
    const delay = Math.min(RETRY_WAIT_MS * 2 ** attempt, MAX_RETRY_WAIT_MS)
    const timer = setTimeout(() => setCanRetry(true), delay)
    return () => {
      clearTimeout(timer)
      setCanRetry(false)
    }
  }, [tilesFailed, attempt])

  return (
    <section aria-label={label} className="relative isolate size-full">
      <MapContainer
        ref={ref}
        center={center}
        zoom={zoom}
        zoomControl={false}
        zoomAnimation={animate}
        fadeAnimation={animate}
        markerZoomAnimation={animate}
        inertia={animate}
        // isolate keeps Leaflet's z-indexes below the notice.
        className="isolate size-full"
      >
        <KeepSize />
        <ZoomControl position="topleft" zoomInTitle="ซูมเข้า" zoomOutTitle="ซูมออก" />
        <Tiles key={attempt} onResult={setTilesFailed} />
        {children}
      </MapContainer>
      {tilesFailed && (
        <ErrorNotice
          className="absolute top-3 right-3 left-16 z-10"
          message="โหลดภาพแผนที่ไม่สำเร็จ"
          waiting={!canRetry}
          onRetry={() => {
            setTilesFailed(false)
            setAttempt((n) => n + 1)
          }}
        />
      )}
    </section>
  )
}
