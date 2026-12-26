import { Check, ChevronDown, LocateFixed, RefreshCw } from 'lucide-react'
import type { Map as LeafletMap } from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../../shared/lib/motion'
import { useAutoRefresh } from '../../shared/lib/useAutoRefresh'
import { useNow } from '../../shared/lib/useNow'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'
import { ErrorNotice, LoadingLabel, NoVehicles, Skeleton } from '../../shared/ui/states'
import { NavigateDialog } from './NavigateDialog'
import { VehicleList } from './VehicleList'
import { VehicleMap } from './VehicleMap'
import { centerOn } from './view'

const FOCUS_ZOOM = 16

export default function MapPage() {
  const { vehicles, loading, failed, selectedId, select, refresh, refreshQuietly, loadedAt } = useVehicles()
  useAutoRefresh(refreshQuietly, loadedAt)
  const now = useNow()
  const map = useRef<LeafletMap>(null)
  const [popupOpen, setPopupOpen] = useState(true)
  const [listOpen, setListOpen] = useState(true)
  const [refreshed, setRefreshed] = useState(false)
  const [target, setTarget] = useState<VehicleItem | null>(null)
  const [navigateOpen, setNavigateOpen] = useState(false)

  useEffect(() => {
    if (!refreshed) return
    const timer = setTimeout(() => setRefreshed(false), 1500)
    return () => clearTimeout(timer)
  }, [refreshed])

  const selected = vehicles?.find((item) => item.id === selectedId)

  const focus = (item: VehicleItem | undefined) => {
    if (!item?.latest || !map.current) return
    setPopupOpen(true)
    const zoom = Math.max(map.current.getZoom(), FOCUS_ZOOM)
    centerOn(map.current, item.latest, zoom, !prefersReducedMotion())
  }

  const onSelect = (id: string) => {
    select(id)
    focus(vehicles?.find((item) => item.id === id))
  }

  const onRefresh = async () => {
    setRefreshed(false)
    setRefreshed(await refresh())
  }

  if (!vehicles) {
    return (
      <div className="flex h-full flex-col-reverse gap-4 p-4 lg:flex-row">
        <title>แผนที่ | RodYuNai</title>
        <h1 className="sr-only">แผนที่</h1>
        {failed ? (
          <ErrorNotice className="m-auto w-full max-w-md" busy={loading} onRetry={() => void refresh()} />
        ) : (
          <>
            <LoadingLabel />
            <div className="flex flex-col gap-3 lg:w-76">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
            <Skeleton className="flex-1" />
          </>
        )}
      </div>
    )
  }

  if (vehicles.length === 0) {
    return (
      <div className="mx-auto max-w-6xl p-4 lg:px-8 lg:py-6">
        <PageHeader title="แผนที่" />
        {failed && <ErrorNotice className="mb-4" busy={loading} onRetry={() => void refresh()} />}
        <NoVehicles />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col-reverse lg:flex-row">
      <title>แผนที่ | RodYuNai</title>
      <h1 className="sr-only">แผนที่</h1>
      <section
        aria-labelledby="vehicle-list-title"
        className="flex max-h-[36%] shrink-0 flex-col border-t border-line bg-panel lg:max-h-none lg:w-80 lg:border-t-0 lg:border-r"
      >
        <div className="hidden h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4 lg:flex">
          <h2 id="vehicle-list-title" className="text-lg font-semibold">
            รถของฉัน
          </h2>
          <span className="rounded-full border border-line px-2.5 text-sm text-ink-muted tabular-nums">
            {vehicles.length} คัน
          </span>
        </div>
        <Button
          variant="ghost"
          className="w-full shrink-0 justify-between! rounded-none! text-ink! lg:hidden"
          aria-expanded={listOpen}
          aria-controls="vehicle-list"
          onClick={() => setListOpen((open) => !open)}
        >
          รถของฉัน
          <ChevronDown
            aria-hidden
            className={`size-5 motion-safe:transition-transform motion-safe:duration-200 ${listOpen ? '' : 'rotate-180'}`}
          />
        </Button>
        <div
          id="vehicle-list"
          className={`min-h-0 overflow-y-auto px-2 pb-2 lg:block lg:pt-2 ${listOpen ? 'appear' : 'hidden'}`}
        >
          {failed && <ErrorNotice className="mb-2" busy={loading} onRetry={() => void onRefresh()} />}
          <VehicleList vehicles={vehicles} selectedId={selectedId} now={now} onSelect={onSelect} />
        </div>
      </section>

      <div className="relative min-h-0 flex-1">
        <VehicleMap
          ref={map}
          vehicles={vehicles}
          selected={selected}
          now={now}
          popupOpen={popupOpen}
          onSelect={onSelect}
          onClosePopup={() => setPopupOpen(false)}
          onNavigate={(item) => {
            setTarget(item)
            setNavigateOpen(true)
          }}
        />
        <div className="absolute right-3 bottom-8 z-10 flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel shadow-float lg:flex-row lg:divide-x lg:divide-y-0">
          <Button
            variant="ghost"
            // Drawn inside the button, because the group clips what is outside.
            className="rounded-none! text-ink! -outline-offset-2! max-lg:w-11 max-lg:px-0!"
            busy={loading}
            onClick={() => void onRefresh()}
          >
            {!loading &&
              (refreshed ? (
                <Check aria-hidden className="appear size-5 text-accent" />
              ) : (
                <RefreshCw aria-hidden className="size-5" />
              ))}
            <span className="max-lg:sr-only">รีเฟรช</span>
          </Button>
          <Button
            variant="ghost"
            // Drawn inside the button, because the group clips what is outside.
            className="rounded-none! text-ink! -outline-offset-2! max-lg:w-11 max-lg:px-0!"
            disabled={!selected?.latest}
            onClick={() => focus(selected)}
          >
            <LocateFixed aria-hidden className="size-5" />
            <span className="max-lg:sr-only">กลับไปที่รถ</span>
          </Button>
        </div>
      </div>

      <NavigateDialog item={target} open={navigateOpen} onClose={() => setNavigateOpen(false)} />
    </div>
  )
}
