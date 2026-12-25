import { CarFront, CircleAlert, Plus, ServerOff, TriangleAlert, type LucideIcon } from 'lucide-react'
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
      className={`appear flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger bg-panel py-2 pr-2 pl-4 ${className}`}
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

type EmptyProps = {
  icon: LucideIcon
  title: string
  hint?: string
  /** Set when the page has no other heading. */
  heading?: boolean
  children?: ReactNode
}

export function EmptyState({ icon: Icon, title, hint, heading = false, children }: EmptyProps) {
  const Title = heading ? 'h1' : 'p'
  return (
    <div className="card appear flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 grid size-12 place-items-center rounded-xl bg-accent-soft text-ink">
        <Icon aria-hidden className="size-6" />
      </span>
      <Title className="text-lg font-semibold">{title}</Title>
      {hint && <p className="mt-1 max-w-sm text-sm text-ink-muted">{hint}</p>}
      {children && <div className="mt-5">{children}</div>}
    </div>
  )
}

export function NoVehicles({ action }: { action?: ReactNode }) {
  return (
    <EmptyState icon={CarFront} title="ยังไม่มีรถ" hint="เพิ่มรถคันแรกเพื่อดูตำแหน่งที่พบล่าสุด">
      {action ?? (
        <Link to="/vehicles" state={{ add: true }} className={buttonClass('primary')}>
          <Plus aria-hidden className="size-5" />
          เพิ่มรถ
        </Link>
      )}
    </EmptyState>
  )
}

export function NoServer() {
  return (
    <EmptyState
      icon={ServerOff}
      title="ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์"
      hint="ใส่ URL ของเซิร์ฟเวอร์ก่อนเริ่มใช้งาน"
      heading
    >
      <Link to="/settings" className={buttonClass('primary')}>
        ไปที่ตั้งค่า
      </Link>
    </EmptyState>
  )
}
