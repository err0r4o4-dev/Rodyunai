import { CarFront, CircleAlert, Plus, ServerOff, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Button, buttonClass } from './Button'

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`skeleton rounded-lg ${className}`} />
}

export function LoadingLabel() {
  return (
    <p role="status" className="sr-only">
      กำลังโหลดข้อมูล
    </p>
  )
}

type ErrorProps = {
  onRetry: () => void
  busy?: boolean
  /** Blocks the retry until a cooldown ends. */
  waiting?: boolean
  message?: string
  className?: string
}

export function ErrorNotice({
  onRetry,
  busy,
  waiting = false,
  message = 'โหลดข้อมูลไม่สำเร็จ',
  className = '',
}: ErrorProps) {
  return (
    <div
      role="alert"
      className={`appear flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger bg-panel p-3 ${className}`}
    >
      <p className="flex items-center gap-2 text-danger">
        <CircleAlert aria-hidden className="size-5 shrink-0" />
        {message}
      </p>
      <Button variant="secondary" busy={busy} disabled={waiting} onClick={onRetry}>
        {waiting ? 'รอสักครู่' : 'ลองอีกครั้ง'}
      </Button>
    </div>
  )
}

export function OldDataWarning({ children }: { children?: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-sm text-warning">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children ?? 'ข้อมูลเก่ากว่า 24 ชั่วโมง รถอาจไม่ได้อยู่ตรงนี้แล้ว'}</span>
    </p>
  )
}

export function NoVehicles({ action }: { action?: ReactNode }) {
  return (
    <div className="appear flex flex-col items-center gap-4 rounded-xl border border-line bg-panel px-6 py-10 text-center">
      <CarFront aria-hidden className="size-10 text-ink-muted" />
      <p className="text-lg font-semibold">ยังไม่มีรถ</p>
      {action ?? (
        <Link to="/vehicles" state={{ add: true }} className={buttonClass('primary')}>
          <Plus aria-hidden className="size-5" />
          เพิ่มรถ
        </Link>
      )}
    </div>
  )
}

export function NoServer() {
  return (
    <div className="appear flex flex-col items-center gap-4 rounded-xl border border-line bg-panel px-6 py-10 text-center">
      <ServerOff aria-hidden className="size-10 text-ink-muted" />
      <h1 className="text-lg font-semibold">ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</h1>
      <Link to="/settings" className={buttonClass('primary')}>
        ไปที่ตั้งค่า
      </Link>
    </div>
  )
}
