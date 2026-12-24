import { Pencil, Plus, Share2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { isOld, relativeTime } from '../../shared/lib/time'
import { useNow } from '../../shared/lib/useNow'
import { useSession } from '../../shared/state/session'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'
import { ErrorNotice, LoadingLabel, NoVehicles, OldDataWarning, Skeleton } from '../../shared/ui/states'
import { ColorDot, VehicleIcon } from '../../shared/ui/VehicleIcon'
import { DeleteDialog } from './DeleteDialog'
import { ShareDialog } from './ShareDialog'
import { VehicleDialog } from './VehicleDialog'

type Editing = { open: boolean; item: VehicleItem | null; session: number }

export function VehiclesPage() {
  const { vehicles, loading, failed, refresh } = useVehicles()
  const isOwner = useSession().role === 'owner'
  const now = useNow()
  const navigate = useNavigate()
  const { state } = useLocation()
  const page = useRef<HTMLDivElement>(null)
  const askedToAdd = Boolean((state as { add?: boolean } | null)?.add)
  const [form, setForm] = useState<Editing>({ open: askedToAdd && isOwner, item: null, session: 0 })
  const [sharing, setSharing] = useState<Editing>({ open: false, item: null, session: 0 })
  const [deleting, setDeleting] = useState<Editing>({ open: false, item: null, session: 0 })

  // Clear the request so a page reload does not open the form again.
  useEffect(() => {
    if (askedToAdd) void navigate('/vehicles', { replace: true, state: null })
  }, [askedToAdd, navigate])

  // A new session resets the fields each time a dialog opens.
  const openForm = (item: VehicleItem | null) =>
    setForm(({ session }) => ({ open: true, item, session: session + 1 }))
  const openShare = (item: VehicleItem) =>
    setSharing(({ session }) => ({ open: true, item, session: session + 1 }))
  const openDelete = (item: VehicleItem) =>
    setDeleting(({ session }) => ({ open: true, item, session: session + 1 }))

  const addButton = (
    <Button onClick={() => openForm(null)}>
      <Plus aria-hidden className="size-5" />
      เพิ่มรถ
    </Button>
  )

  return (
    <div ref={page} className="p-4 lg:p-8">
      <PageHeader title="รถของฉัน">{isOwner && vehicles && vehicles.length > 0 && addButton}</PageHeader>
      {failed && <ErrorNotice className="mb-4" busy={loading} onRetry={() => void refresh()} />}
      {!vehicles && !failed && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <LoadingLabel />
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
        </div>
      )}
      {vehicles?.length === 0 && <NoVehicles action={addButton} />}
      {vehicles && vehicles.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {vehicles.map((item) => (
            <li key={item.id} className="card appear flex flex-col">
              <div className="flex flex-1 flex-col items-center gap-2 p-5 text-center">
                <VehicleIcon type={item.type} className="size-12" />
                <h2 className="flex items-center gap-2 text-lg font-semibold wrap-anywhere">
                  <ColorDot color={item.color} />
                  {item.name}
                </h2>
                <p className="text-sm text-ink-muted">
                  {item.latest ? `พบล่าสุดเมื่อ ${relativeTime(item.latest.seenAt, now)}` : 'ยังไม่พบตำแหน่ง'}
                </p>
                {item.latest && isOld(item.latest.seenAt, now) && <OldDataWarning />}
              </div>
              {isOwner && (
                <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
                  <Button variant="ghost" aria-label={`แชร์ ${item.name}`} onClick={() => openShare(item)}>
                    <Share2 aria-hidden className="size-5" />
                  </Button>
                  <Button variant="ghost" aria-label={`แก้ไข ${item.name}`} onClick={() => openForm(item)}>
                    <Pencil aria-hidden className="size-5" />
                  </Button>
                  <Button variant="ghost" aria-label={`ลบ ${item.name}`} onClick={() => openDelete(item)}>
                    <Trash2 aria-hidden className="size-5" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <VehicleDialog
        open={form.open}
        item={form.item}
        session={form.session}
        onClose={() => setForm((current) => ({ ...current, open: false }))}
      />
      <ShareDialog
        open={sharing.open}
        item={sharing.item}
        session={sharing.session}
        onClose={() => setSharing((current) => ({ ...current, open: false }))}
      />
      <DeleteDialog
        open={deleting.open}
        item={deleting.item}
        session={deleting.session}
        onClose={() => setDeleting((current) => ({ ...current, open: false }))}
        // The button that opened the dialog is gone, so focus needs a new home.
        onDeleted={() => page.current?.querySelector('h1')?.focus()}
      />
    </div>
  )
}
