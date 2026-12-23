import type { VehicleItem } from '../../shared/state/vehicles'
import { buttonClass } from '../../shared/ui/Button'
import { Dialog } from '../../shared/ui/Dialog'

type Props = { item: VehicleItem | null; open: boolean; onClose: () => void }

export function NavigateDialog({ item, open, onClose }: Props) {
  const destination = item?.latest ? `${item.latest.lat},${item.latest.lng}` : ''
  const apps = [
    { name: 'Apple Maps', url: `https://maps.apple.com/?daddr=${destination}` },
    { name: 'Google Maps', url: `https://www.google.com/maps/dir/?api=1&destination=${destination}` },
  ]
  return (
    <Dialog open={open} onClose={onClose} title={`นำทางไปจุดที่พบ${item ? ` ${item.name} ` : ''}ล่าสุด`}>
      <div className="flex flex-col gap-3">
        {apps.map((app) => (
          <a
            key={app.name}
            href={app.url}
            target="_blank"
            rel="noreferrer"
            className={buttonClass('secondary')}
            onClick={onClose}
          >
            {app.name}
          </a>
        ))}
      </div>
    </Dialog>
  )
}
