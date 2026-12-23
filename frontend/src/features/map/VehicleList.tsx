import { isOld, relativeTime } from '../../shared/lib/time'
import type { VehicleItem } from '../../shared/state/vehicles'
import { OldDataWarning } from '../../shared/ui/states'
import { ColorDot, VehicleIcon } from '../../shared/ui/VehicleIcon'

type Props = {
  vehicles: VehicleItem[]
  selectedId: string | null
  now: number
  onSelect: (id: string) => void
}

export function VehicleList({ vehicles, selectedId, now, onSelect }: Props) {
  return (
    <ul className="flex flex-col gap-2 pt-1">
      {vehicles.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-pressed={item.id === selectedId}
            onClick={() => onSelect(item.id)}
            className={
              'flex w-full items-center gap-3 rounded-xl border p-3 text-left ' +
              'transition-[background-color,border-color,scale] duration-150 ease-out motion-safe:active:scale-[0.98] ' +
              (item.id === selectedId
                ? 'border-accent bg-accent-soft'
                : 'border-line hover:bg-hover active:bg-accent-soft')
            }
          >
            <ColorDot color={item.color} />
            <VehicleIcon type={item.type} className="size-6 shrink-0" />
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
