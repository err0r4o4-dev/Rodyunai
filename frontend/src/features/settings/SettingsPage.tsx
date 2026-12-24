import { CircleAlert, CircleCheck, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApi } from '../../shared/api/context'
import { readServerUrl, writeServerUrl } from '../../shared/lib/serverUrl'
import { writeStorage } from '../../shared/lib/storage'
import { isOld } from '../../shared/lib/time'
import { useNow } from '../../shared/lib/useNow'
import { useSession } from '../../shared/state/session'
import { useVehicles } from '../../shared/state/vehicles'
import { Button } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'
import { Segmented } from '../../shared/ui/Segmented'
import { OldDataWarning } from '../../shared/ui/states'
import { useToast } from '../../shared/ui/toast'

type Theme = 'dark' | 'light'

export function SettingsPage() {
  const { vehicles } = useVehicles()
  const { status } = useSession()
  const now = useNow()
  const old = vehicles?.filter((item) => item.latest && isOld(item.latest.seenAt, now)) ?? []

  return (
    <div className="max-w-3xl p-4 lg:p-8">
      <PageHeader title="ตั้งค่า" />
      <div className="flex flex-col gap-4">
        {old.length > 0 && (
          <div className="card appear flex flex-wrap items-center justify-between gap-x-4 border-warning px-3 py-1">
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

function AccountCard() {
  const { signOut } = useSession()
  const toast = useToast()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const leave = async () => {
    setBusy(true)
    try {
      await signOut()
      await navigate('/') // shows the login page
    } catch {
      toast('ออกจากระบบไม่สำเร็จ ลองอีกครั้ง')
      setBusy(false)
    }
  }
  return (
    <section className="card appear flex flex-wrap items-center justify-between gap-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">บัญชี</h2>
        <p className="text-sm text-ink-muted">ออกจากระบบเฉพาะอุปกรณ์นี้</p>
      </div>
      <Button variant="secondary" busy={busy} onClick={() => void leave()}>
        ออกจากระบบ
      </Button>
    </section>
  )
}

function ThemeCard() {
  // index.html sets the attribute before React starts.
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  )
  const change = (next: Theme) => {
    document.documentElement.dataset.theme = next
    writeStorage('rodyunai-theme', next)
    setTheme(next)
  }
  return (
    <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">ธีม</h2>
        <p className="text-sm text-ink-muted">เลือกรูปแบบการแสดงผลของแอป</p>
      </div>
      <Segmented
        label="ธีม"
        name="theme"
        className="w-full sm:w-60"
        value={theme}
        onChange={change}
        options={[
          { value: 'dark', label: 'มืด', icon: <Moon aria-hidden className="size-5" /> },
          { value: 'light', label: 'สว่าง', icon: <Sun aria-hidden className="size-5" /> },
        ]}
      />
    </section>
  )
}

function parseServerUrl(text: string): string | null {
  if (!URL.canParse(text.trim())) return null
  const url = new URL(text.trim())
  // A URL with a password must not end up in browser storage.
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null
  // The password would travel unencrypted, except on this machine.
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
    <section className="card p-5">
      <h2 className="text-lg font-semibold">การเชื่อมต่อเซิร์ฟเวอร์</h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (status !== 'busy') void connect()
        }}
      >
        <label htmlFor="server-url" className="text-sm text-ink-muted">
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
    </section>
  )
}
