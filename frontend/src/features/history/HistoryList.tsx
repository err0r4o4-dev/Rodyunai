import { Flag } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { bangkokDate, formatClock, formatDay } from '../../shared/lib/time'
import { accuracyText, sourceText } from '../../shared/lib/vehicle'
import type { Location } from '../../shared/types'
import { ColorDot } from '../../shared/ui/VehicleIcon'

type Props = {
  locations: Location[]
  /** Extra text by location id, for the first point after a long gap. */
  labels: Map<string, string>
  grouped: boolean
  color: string
  selectedId: string | null
  onSelect: (id: string) => void
}

export function HistoryList({ locations, labels, grouped, color, selectedId, onSelect }: Props) {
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
    <section aria-labelledby="history-list-title" className="card flex max-h-80 min-h-0 flex-col lg:max-h-none">
      <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
        <h2 id="history-list-title" className="font-semibold">
          จุดที่พบ
        </h2>
        <span className="text-sm text-ink-muted tabular-nums">{locations.length} จุด</span>
      </div>
      <div ref={list} className="min-h-0 overflow-y-auto p-2">
        {[...groups].map(([date, items]) => (
          <section key={date}>
            {grouped && (
              <h3 className="sticky -top-2 z-10 bg-panel px-2 py-2 text-sm font-semibold text-ink-muted">
                {formatDay(items[0]!.seenAt)}
              </h3>
            )}
            <ol>
              {items.map((item) => (
                <li key={item.id} className="timeline-item appear">
                  <button
                    type="button"
                    aria-pressed={item.id === selectedId}
                    onClick={() => onSelect(item.id)}
                    className={
                      'flex min-h-11 w-full scroll-mt-10 items-start gap-3 rounded-lg px-2 py-2 text-left ' +
                      'transition-[background-color,scale] duration-150 ease-out motion-safe:active:scale-[0.98] ' +
                      (item.id === selectedId ? 'bg-accent-soft' : 'hover:bg-hover active:bg-accent-soft')
                    }
                  >
                    {/* Above the timeline, and centered on the first line of text. */}
                    <span className="relative z-1 flex h-lh items-center">
                      <ColorDot color={color} />
                    </span>
                    <time dateTime={item.seenAt} className="font-semibold tabular-nums">
                      {formatClock(item.seenAt)}
                    </time>
                    <span className={`text-sm ${item.id === selectedId ? 'text-ink' : 'text-ink-muted'}`}>
                      {accuracyText(item)}
                      <br />
                      {sourceText(item)}
                      {labels.has(item.id) && (
                        <span className="appear mt-0.5 flex items-start gap-1.5 font-semibold text-ink">
                          <Flag aria-hidden className="mt-0.5 size-4 shrink-0" />
                          <span>{labels.get(item.id)}</span>
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </section>
  )
}
