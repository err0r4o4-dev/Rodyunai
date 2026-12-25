import { CircleAlert, CircleCheck, Moon, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useApi } from '../../shared/api/context'
import { readServerUrl, writeServerUrl } from '../../shared/lib/serverUrl'
import { setTheme, useTheme } from '../../shared/lib/theme'
import { isOld } from '../../shared/lib/time'
import { useNow } from '../../shared/lib/useNow'
import { useSession } from '../../shared/state/session'
import { useSignOut } from '../../shared/state/useSignOut'
import { useVehicles } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'
import { Segmented } from '../../shared/ui/Segmented'
import { OldDataWarning } from '../../shared/ui/states'

export function SettingsPage() {
  const { vehicles } = useVehicles()
  const { status } = useSession()
  const now = useNow()
  const old = vehicles?.filter((item) => item.latest && isOld(item.latest.seenAt, now)) ?? []

  return (
    <div className="mx-auto max-w-5xl p-4 lg:px-8 lg:py-6">
      <PageHeader title="ตั้งค่า" description="ธีม เซิร์ฟเวอร์ และบัญชีบนอุปกรณ์นี้" />
      <div className="flex flex-col">
        {old.length > 0 && (
          <div className="card appear mb-4 flex flex-wrap items-center justify-between gap-x-4 border-warning px-4 py-1">
            <OldDataWarning>
              ข้อมูลเก่ากว่า 24 ชั่วโมง: {old.map((item) => item.name).join(', ')}
            </OldDataWarning>
            <Link
              to="/"
              className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-ink underline transition-colors duration-150 hover:bg-hover active:bg-accent-soft"
              >
              ดูบนแผนที่
            </Link>
          </div>
        )}
        <ThemeCard />
        <ServerCard />
        {status === 'signed-in' && <AccountCard />}
      </div>
    </div>
  )
}

type SectionProps = { title: string; description: string; children: ReactNode }

/** The heading sits beside the card on wide screens and above it on phones. */
function Section({ title, description, children }: SectionProps) {
  return (
    <section className="grid gap-3 border-b border-line py-6 first:pt-0 last:border-b-0 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-ink-muted">{description}</p>
      </div>
      <div className="card p-4 lg:p-5">{children}</div>
    </section>
  )
}

function AccountCard() {
  const { role } = useSession()
  const { busy, leave } = useSignOut()
  return (
    <Section title="บัญชี" description="ออกจากระบบเฉพาะอุปกรณ์นี้">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>{role === 'owner' ? 'เข้าใช้ด้วยรหัสเจ้าของ' : 'เข้าใช้ด้วยรหัสของรถ'}</p>
        <Button variant="secondary" busy={busy} onClick={() => void leave()}>
          ออกจากระบบ
        </Button>
      </div>
    </Section>
  )
}

function ThemeCard() {
  return (
    <Section title="ธีม" description="เลือกรูปแบบการแสดงผลของแอป">
      <Segmented
        label="ธีม"
        name="theme"
        className="w-full sm:w-60"
        value={useTheme()}
        onChange={setTheme}
        options={[
          { value: 'dark', label: 'มืด', icon: <Moon aria-hidden className="size-4.5" /> },
          { value: 'light', label: 'สว่าง', icon: <Sun aria-hidden className="size-4.5" /> },
        ]}
      />
    </Section>
  )
}

function parseServerUrl(text: string): string | null {
  if (!URL.canParse(text.trim())) return null
  const url = new URL(text.trim())
  // A URL with a password must not end up in browser storage.
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null
  // The code would travel unencrypted, except on this machine.
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null
  return url.href.replace(/\/$/, '')
}

function ServerCard() {
  const api = useApi()
  const { check } = useSession()
  const [saved, setSaved] = useState(readServerUrl)
  const [text, setText] = useState(saved ?? '')
  const [status, setStatus] = useState<'idle' | 'busy' | 'ok' | 'failed'>('idle')

  const connect = async () => {
    setStatus('busy')
    try {
      const url = parseServerUrl(text)
      if (!url) throw new Error('Invalid URL')
      await api.checkHealth(url)
      writeServerUrl(url)
      // Starts over with the new server, including the login.
      void check()
      setSaved(url)
      setText(url)
      setStatus('ok')
    } catch {
      // The previously saved URL stays as it was.
      setStatus('failed')
    }
  }

  return (
    <Section title="การเชื่อมต่อเซิร์ฟเวอร์" description="ที่อยู่ของเซิร์ฟเวอร์ที่เก็บข้อมูลรถ">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (status !== 'busy') void connect()
        }}
      >
        <label htmlFor="server-url" className="font-semibold">
          URL ของเซิร์ฟเวอร์ RodYuNai
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input
            id="server-url"
            type="url"
            className="field sm:flex-1"
            placeholder="https://example.com"
            autoComplete="off"
            value={text}
            readOnly={status === 'busy'}
            aria-invalid={status === 'failed'}
            aria-describedby="server-status"
            onChange={(event) => {
              setText(event.target.value)
              setStatus('idle')
            }}
          />
          <Button type="submit" busy={status === 'busy'}>
            {status === 'busy' ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อ'}
          </Button>
        </div>
        <div id="server-status" role="status" className="mt-3 min-h-6 text-sm">
          {status === 'ok' && (
            <p className="appear flex items-center gap-2 text-accent">
              <CircleCheck aria-hidden className="size-5 shrink-0" />
              เชื่อมต่อแล้ว
            </p>
          )}
          {status === 'failed' && (
            <p className="appear flex items-center gap-2 text-danger">
              <CircleAlert aria-hidden className="size-5 shrink-0" />
              เชื่อมต่อไม่สำเร็จ ตรวจ URL แล้วลองอีกครั้ง
            </p>
          )}
          {status === 'idle' && !saved && <p className="text-ink-muted">ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</p>}
        </div>
      </form>
    </Section>
  )
}
