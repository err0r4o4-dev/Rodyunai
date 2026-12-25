import { isOld, relativeTime } from '../../shared/lib/time'
import type { VehicleItem } from '../../shared/state/vehicles'
import { OldDataWarning } from '../../shared/ui/states'
import { VehicleBadge } from '../../shared/ui/VehicleIcon'

type Props = {
  vehicles: VehicleItem[]
  selectedId: string | null
  now: number
  onSelect: (id: string) => void
}

export function VehicleList({ vehicles, selectedId, now, onSelect }: Props) {
  return (
    <ul className="flex flex-col gap-1">
      {vehicles.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-pressed={item.id === selectedId}
            onClick={() => onSelect(item.id)}
            className={
              'flex w-full items-center gap-3 rounded-lg border p-2.5 text-left ' +
              'transition-[background-color,border-color,scale] duration-150 ease-out motion-safe:active:scale-[0.98] ' +
              (item.id === selectedId
                ? 'border-accent bg-accent-soft'
                : 'border-transparent hover:bg-hover active:bg-accent-soft')
            }
          >
            <VehicleBadge type={item.type} color={item.color} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold wrap-anywhere">{item.name}</span>
              <span className={`block text-sm ${item.id === selectedId ? 'text-ink' : 'text-ink-muted'}`}>
                {item.latest ? `พบล่าสุดเมื่อ ${relativeTime(item.latest.seenAt, now)}` : 'ยังไม่พบตำแหน่ง'}
              </span>
              {item.latest && isOld(item.latest.seenAt, now) && <OldDataWarning />}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
