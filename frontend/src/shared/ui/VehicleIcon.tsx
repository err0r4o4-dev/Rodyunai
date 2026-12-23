import { Bike, CarFront, Motorbike, Truck } from 'lucide-react'
import type { VehicleType } from '../types'

const ICONS = { motorcycle: Motorbike, car: CarFront, bicycle: Bike, other: Truck }

export function VehicleIcon({ type, className }: { type: VehicleType; className?: string }) {
  const Icon = ICONS[type]
  return <Icon aria-hidden className={className} />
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
