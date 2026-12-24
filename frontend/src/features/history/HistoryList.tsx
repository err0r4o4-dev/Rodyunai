import { useEffect, useRef } from 'react'
import { bangkokDate, formatClock, formatDay } from '../../shared/lib/time'
import { accuracyText, sourceText } from '../../shared/lib/vehicle'
import type { Location } from '../../shared/types'
import { ColorDot } from '../../shared/ui/VehicleIcon'

type Props = {
  locations: Location[]
  grouped: boolean
  color: string
  selectedId: string | null
  onSelect: (id: string) => void
}

export function HistoryList({ locations, grouped, color, selectedId, onSelect }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const groups = new Map<string, Location[]>()
  for (const item of locations) {
    const date = bangkokDate(new Date(item.seenAt).getTime())
    groups.set(date, [...(groups.get(date) ?? []), item])
  }

  // A point chosen on the map may be outside the visible part of the list.
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])

  return (
    <div ref={list} className="card max-h-80 overflow-y-auto p-2 lg:max-h-none">
      {[...groups].map(([date, items]) => (
        <section key={date}>
          {grouped && (
            <h2 className="px-2 pt-3 pb-1 text-sm font-semibold text-ink-muted">
              {formatDay(items[0]!.seenAt)}
            </h2>
          )}
          <ol>
            {items.map((item) => (
              <li key={item.id} className="appear">
                <button
                  type="button"
                  aria-pressed={item.id === selectedId}
                  onClick={() => onSelect(item.id)}
                  className={
                    'flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left ' +
                    'transition-[background-color,scale] duration-150 ease-out motion-safe:active:scale-[0.98] ' +
                    (item.id === selectedId ? 'bg-accent-soft' : 'hover:bg-hover active:bg-accent-soft')
                  }
                >
                  <ColorDot color={color} />
                  <time dateTime={item.seenAt} className="font-semibold tabular-nums">
                    {formatClock(item.seenAt)}
                  </time>
                  <span className={`text-sm ${item.id === selectedId ? 'text-ink' : 'text-ink-muted'}`}>
                    {accuracyText(item)}
                    <br />
                    {sourceText(item)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}
