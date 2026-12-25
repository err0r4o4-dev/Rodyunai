import { Pencil, Plus, Share2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { isOld, relativeTime } from '../../shared/lib/time'
import { useNow } from '../../shared/lib/useNow'
import { typeLabel } from '../../shared/lib/vehicle'
import { useSession } from '../../shared/state/session'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import { Button, ICON_BUTTON } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'
import { ErrorNotice, LoadingLabel, NoVehicles, OldDataWarning, Skeleton } from '../../shared/ui/states'
import { VehicleBadge } from '../../shared/ui/VehicleIcon'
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
    <div ref={page} className="mx-auto max-w-6xl p-4 lg:px-8 lg:py-6">
      <PageHeader
        title="รถของฉัน"
        description={isOwner ? 'เพิ่ม แก้ไข และแชร์รถของคุณ' : 'รถที่ดูได้ด้วยรหัสของคุณ'}
      >
        {isOwner && vehicles && vehicles.length > 0 && addButton}
      </PageHeader>
      {failed && <ErrorNotice className="mb-4" busy={loading} onRetry={() => void refresh()} />}
      {!vehicles && !failed && (
        <div className="flex flex-col gap-3">
          <LoadingLabel />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      )}
      {vehicles?.length === 0 && <NoVehicles action={addButton} />}
      {vehicles && vehicles.length > 0 && (
        <ul className="flex flex-col gap-3 md:gap-0 md:overflow-hidden md:rounded-xl md:border md:border-line">
          {vehicles.map((item) => (
            <li
              key={item.id}
              className="vehicle-card appear md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_8.5rem] md:items-center"
            >
              <div className="flex items-center gap-3 px-4 pt-4 md:py-4">
                <VehicleBadge type={item.type} color={item.color} />
                <div className="min-w-0">
                  <h2 className="font-semibold wrap-anywhere">{item.name}</h2>
                  <p className="text-sm text-ink-muted">{typeLabel(item.type)}</p>
                </div>
              </div>
              <div className="px-4 pt-3 pb-4 text-sm md:py-4">
                <p className={item.latest ? '' : 'text-ink-muted'}>
                  {item.latest ? `พบล่าสุดเมื่อ ${relativeTime(item.latest.seenAt, now)}` : 'ยังไม่พบตำแหน่ง'}
                </p>
                {item.latest && isOld(item.latest.seenAt, now) && <OldDataWarning />}
              </div>
              {isOwner && (
                <div className="flex justify-end gap-1 border-t border-line p-2 md:border-t-0 md:pr-4">
                  <Button
                    variant="ghost"
                    className={ICON_BUTTON}
                    aria-label={`แชร์ ${item.name}`}
                    title="แชร์"
                    onClick={() => openShare(item)}
                  >
                    <Share2 aria-hidden className="size-4.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    className={ICON_BUTTON}
                    aria-label={`แก้ไข ${item.name}`}
                    title="แก้ไข"
                    onClick={() => openForm(item)}
                  >
                    <Pencil aria-hidden className="size-4.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    className={`${ICON_BUTTON} hover:text-danger!`}
                    aria-label={`ลบ ${item.name}`}
                    title="ลบ"
                    onClick={() => openDelete(item)}
                  >
                    <Trash2 aria-hidden className="size-4.5" />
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
