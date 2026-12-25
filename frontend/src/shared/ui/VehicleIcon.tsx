import { Bike, CarFront, Motorbike, Truck } from 'lucide-react'
import type { VehicleType } from '../types'

const ICONS = { motorcycle: Motorbike, car: CarFront, bicycle: Bike, other: Truck }

export function VehicleIcon({ type, className }: { type: VehicleType; className?: string }) {
  const Icon = ICONS[type]
  return <Icon aria-hidden className={className} />
}

/** Type icon in a tile, with the vehicle color in the corner. */
export function VehicleBadge({ type, color }: { type: VehicleType; color: string }) {
  return (
    <span className="relative grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-canvas text-ink">
      <VehicleIcon type={type} className="size-5" />
      <span
        aria-hidden
        className="absolute -right-1 -bottom-1 size-3.5 rounded-full border-2 border-panel"
        style={{ backgroundColor: color }}
      />
    </span>
  )
}

export function ColorDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-3 shrink-0 rounded-full border border-ink/40"
      style={{ backgroundColor: color }}
    />
  )
}
