import { MapPinOff } from 'lucide-react'
import { useState } from 'react'
import {
  bangkokDate,
  dateRange,
  isOld,
  isRangeInvalid,
  isRangeTooLong,
  MAX_RANGE_DAYS,
  type CustomRange,
  type RangePreset,
} from '../../shared/lib/time'
import { useAutoRefresh } from '../../shared/lib/useAutoRefresh'
import { useNow } from '../../shared/lib/useNow'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import { PageHeader } from '../../shared/ui/PageHeader'
import { Segmented } from '../../shared/ui/Segmented'
import { EmptyState, ErrorNotice, LoadingLabel, NoVehicles, OldDataWarning, Skeleton } from '../../shared/ui/states'
import { HistoryList } from './HistoryList'
import { HistoryMap } from './HistoryMap'
import { returnLabels } from './gaps'
import { useEarlierPoint, useHistory } from './useHistory'

const PRESETS: { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'วันนี้' },
  { value: 'week', label: '7 วัน' },
  { value: 'custom', label: 'กำหนดเอง' },
]

export default function HistoryPage() {
  const { vehicles, loading, failed, selectedId, select, refresh, refreshQuietly, loadedAt } = useVehicles()
  useAutoRefresh(refreshQuietly, loadedAt)
  const vehicle = vehicles?.find((item) => item.id === selectedId)
  return (
    <div className="mx-auto flex min-h-full max-w-7xl flex-col p-4 lg:h-full lg:px-8 lg:py-6">
      <PageHeader title="ประวัติ" description="จุดที่พบรถย้อนหลัง" />
      {failed && !vehicle && <ErrorNotice className="mb-4" busy={loading} onRetry={() => void refresh()} />}
      {!vehicles && !failed && <HistorySkeleton />}
      {vehicles && !vehicle && <NoVehicles />}
      {vehicles && vehicle && <HistoryView vehicles={vehicles} vehicle={vehicle} onSelect={select} />}
    </div>
  )
}

function HistorySkeleton() {
  return (
    <div className="grid flex-1 gap-4 lg:grid-cols-[20rem_1fr]">
      <LoadingLabel />
      <Skeleton className="min-h-64" />
      <Skeleton className="min-h-80" />
    </div>
  )
}

type ViewProps = { vehicles: VehicleItem[]; vehicle: VehicleItem; onSelect: (id: string) => void }

function HistoryView({ vehicles, vehicle, onSelect }: ViewProps) {
  const { loading, failed: vehiclesFailed, refresh } = useVehicles()
  const now = useNow()
  const today = bangkokDate(now)
  const [preset, setPreset] = useState<RangePreset>('today')
  const [custom, setCustom] = useState<CustomRange>({ start: today, end: today })
  const [pointId, setPointId] = useState<string | null>(null)

  const isCustom = preset === 'custom'
  const incomplete = isCustom && (!custom.start || !custom.end)
  const rangeError =
    !isCustom || incomplete
      ? null
      : isRangeInvalid(custom)
        ? 'วันเริ่มต้องไม่อยู่หลังวันสิ้นสุด'
        : isRangeTooLong(custom)
          ? `เลือกได้ครั้งละไม่เกิน ${MAX_RANGE_DAYS} วัน`
          : null
  const query =
    incomplete || rangeError ? null : { vehicleId: vehicle.id, ...dateRange(preset, today, custom) }
  const { locations, refreshes, failed: historyFailed, retry, refreshQuietly } = useHistory(query)
  useAutoRefresh(refreshQuietly)
  const earlier = useEarlierPoint(query, locations, refreshes)
  const failed = query !== null && historyFailed
  // One notice covers both requests, because they usually fail together.
  const onRetry = () => {
    if (vehiclesFailed) void refresh()
    if (failed) void (locations ? refreshQuietly() : retry())
  }
  const grouped = preset === 'week' || (isCustom && custom.start !== custom.end)

  const dateField = (field: keyof CustomRange, label: string) => (
    <label className="min-w-0 flex-1 text-sm text-ink-muted">
      {label}
      <input
        type="date"
        className="field mt-1"
        value={custom[field]}
        max={today}
        aria-invalid={Boolean(rangeError)}
        aria-describedby={rangeError ? 'range-error' : undefined}
        onChange={(event) => setCustom({ ...custom, [field]: event.target.value })}
      />
    </label>
  )

  return (
    <>
      <div className="card mb-4 p-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="sm:w-72">
            <span className="sr-only">เลือกรถ</span>
            <select className="field" value={vehicle.id} onChange={(event) => onSelect(event.target.value)}>
              {vehicles.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <Segmented
            label="ช่วงเวลา"
            name="range"
            className="sm:ml-auto sm:w-80"
            value={preset}
            options={PRESETS}
            onChange={setPreset}
          />
        </div>

        {isCustom && (
          <div className="appear mt-3 border-t border-line pt-3">
            <div className="flex flex-col gap-3 min-[360px]:flex-row sm:max-w-md">
              {dateField('start', 'วันเริ่มต้น')}
              {dateField('end', 'วันสิ้นสุด')}
            </div>
            {rangeError && (
              <p id="range-error" role="alert" className="mt-2 text-sm text-danger">
                {rangeError}
              </p>
            )}
          </div>
        )}
      </div>

      {vehicle.latest && isOld(vehicle.latest.seenAt, now) && (
        <div className="card mb-4 border-warning p-3">
          <OldDataWarning />
        </div>
      )}

      {(vehiclesFailed || failed) && <ErrorNotice className="mb-4" busy={loading} onRetry={onRetry} />}
      {query && !failed && !locations && <HistorySkeleton />}
      {query && locations?.length === 0 && (
        <EmptyState icon={MapPinOff} title="ไม่พบตำแหน่งในช่วงนี้" hint="ลองเลือกช่วงเวลาอื่น" />
      )}
      {query && locations && locations.length > 0 && (
        // The list and the map receive the same array, so their counts always match.
        <div className="grid min-h-0 flex-1 gap-4 max-lg:grid-rows-[auto_1fr] lg:grid-cols-[20rem_1fr]">
          <HistoryList
            locations={locations}
            labels={returnLabels(locations, earlier)}
            grouped={grouped}
            color={vehicle.color}
            selectedId={pointId}
            onSelect={setPointId}
          />
          <HistoryMap
            locations={locations}
            color={vehicle.color}
            selectedId={pointId}
            onSelect={setPointId}
          />
        </div>
      )}
    </>
  )
}
