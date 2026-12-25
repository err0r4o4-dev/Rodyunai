import { Check, Copy, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useApi } from '../../shared/api/context'
import { formatFull } from '../../shared/lib/time'
import type { VehicleItem } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { Dialog } from '../../shared/ui/Dialog'
import { ErrorNotice, LoadingLabel, Skeleton } from '../../shared/ui/states'
import { useToast } from '../../shared/ui/toast'

type Props = { open: boolean; item: VehicleItem | null; session: number; onClose: () => void }

export function ShareDialog({ open, item, session, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onClose={onClose} locked={busy} title={`แชร์ ${item?.name ?? ''}`}>
      {item && <ShareCode key={session} id={item.id} busy={busy} setBusy={setBusy} />}
    </Dialog>
  )
}

type Known = { createdAt: string | null } | 'loading' | 'failed'

function ShareCode({ id, busy, setBusy }: { id: string; busy: boolean; setBusy: (busy: boolean) => void }) {
  const api = useApi()
  const toast = useToast()
  const [known, setKnown] = useState<Known>('loading')
  /** Only right after it was made. The server cannot show it again. */
  const [code, setCode] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(
    () =>
      api.getAccessCode(id).then(
        (createdAt) => setKnown({ createdAt }),
        () => setKnown('failed'),
      ),
    [api, id],
  )
  useEffect(() => void load(), [load])

  const change = async (run: () => Promise<void>, failure: string) => {
    setBusy(true)
    setMessage('')
    try {
      await run()
    } catch {
      // The server may have done it although the answer was lost, so an old code may be dead.
      setCode(null)
      setMessage(failure)
      await load()
    } finally {
      setBusy(false)
    }
  }
  const create = () =>
    change(async () => {
      const created = await api.createAccessCode(id)
      setCode(created)
      setCopied(false)
      setKnown({ createdAt: new Date().toISOString() })
    }, 'สร้างรหัสไม่สำเร็จ ลองอีกครั้ง')
  const cancel = () =>
    change(async () => {
      await api.deleteAccessCode(id)
      setCode(null)
      setKnown({ createdAt: null })
      toast('ยกเลิกรหัสแล้ว')
    }, 'ยกเลิกรหัสไม่สำเร็จ ลองอีกครั้ง')
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setMessage('')
    } catch {
      setMessage('คัดลอกไม่สำเร็จ เลือกรหัสแล้วคัดลอกเอง')
    }
  }

  if (known === 'loading')
    return (
      <>
        <LoadingLabel />
        <Skeleton className="h-28" />
      </>
    )
  if (known === 'failed')
    return (
      <ErrorNotice
        onRetry={() => {
          setKnown('loading')
          void load()
        }}
      />
    )

  const exists = known.createdAt !== null
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-1.5 text-sm text-warning">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>ใครมีรหัสจะเห็นตำแหน่งและประวัติของรถคันนี้ แต่แก้ไขหรือลบไม่ได้</span>
      </p>
      {code ? (
        <div className="appear flex flex-col gap-2">
          <p className="rounded-lg border border-field-line bg-canvas p-3 text-center text-lg font-semibold select-all">
            {code}
          </p>
          <Button disabled={busy} onClick={() => void copy(code)}>
            {copied ? <Check aria-hidden className="size-5" /> : <Copy aria-hidden className="size-5" />}
            {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
          </Button>
          <p className="text-sm text-ink-muted">รหัสนี้แสดงครั้งเดียว ถ้าลืมต้องสร้างใหม่</p>
        </div>
      ) : (
        <p>{known.createdAt ? `มีรหัสแล้ว สร้างเมื่อ ${formatFull(known.createdAt)}` : 'ยังไม่มีรหัสสำหรับรถคันนี้'}</p>
      )}
      {exists && (
        <p className="text-sm text-ink-muted">ถ้าสร้างใหม่หรือยกเลิก ทุกคนที่ใช้รหัสเดิมจะดูรถคันนี้ไม่ได้ทันที</p>
      )}
      {message && (
        <p role="alert" className="appear text-danger">
          {message}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {exists && (
          <Button variant="danger" disabled={busy} onClick={() => void cancel()}>
            ยกเลิกรหัส
          </Button>
        )}
        <Button variant={exists ? 'secondary' : 'primary'} busy={busy} onClick={() => void create()}>
          {exists ? 'สร้างรหัสใหม่' : 'สร้างรหัส'}
        </Button>
      </div>
    </div>
  )
}
