import { useRef, useState } from 'react'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { Dialog } from '../../shared/ui/Dialog'
import { useToast } from '../../shared/ui/toast'

type Props = {
  open: boolean
  item: VehicleItem | null
  session: number
  onClose: () => void
  onDeleted: () => void
}

export function DeleteDialog({ open, item, session, onClose, onDeleted }: Props) {
  const { remove } = useVehicles()
  const toast = useToast()
  const deleted = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failedSession, setFailedSession] = useState<number | null>(null)

  const confirm = async () => {
    if (!item) return
    setBusy(true)
    setFailedSession(null)
    try {
      await remove(item.id)
      deleted.current = true
      onClose()
      toast('ลบแล้ว')
    } catch {
      setFailedSession(session)
    } finally {
      setBusy(false)
    }
  }

  const handleClose = () => {
    onClose()
    // The page stays inert until the dialog has closed, so focus can only move now.
    if (deleted.current) onDeleted()
    deleted.current = false
  }

  return (
    <Dialog open={open} onClose={handleClose} locked={busy} title={`ลบ ${item?.name ?? ''}?`}>
      <p className="text-ink-muted">
        รถคันนี้จะหายไปจากแผนที่และรายการรถ ประวัติตำแหน่งทั้งหมดของรถคันนี้จะถูกลบด้วยและกู้คืนไม่ได้
      </p>
      {failedSession === session && (
        <p role="alert" className="appear mt-3 text-danger">
          ลบไม่สำเร็จ ลองอีกครั้ง
        </p>
      )}
      <div className="mt-5 flex justify-end gap-3">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          ยกเลิก
        </Button>
        <Button variant="danger" busy={busy} onClick={() => void confirm()}>
          ลบ
        </Button>
      </div>
    </Dialog>
  )
}
