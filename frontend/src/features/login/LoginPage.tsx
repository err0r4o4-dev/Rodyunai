import { CircleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useApi } from '../../shared/api/context'
import { StatusError } from '../../shared/api/http'
import { CookieError, useSession } from '../../shared/state/session'
import { Button, buttonClass } from '../../shared/ui/Button'
import { PageHeader } from '../../shared/ui/PageHeader'

const GOOGLE_FAILED = 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ'

function explain(error: unknown): string {
  if (error instanceof CookieError)
    return 'เบราว์เซอร์ไม่บันทึกการเข้าสู่ระบบ ตรวจว่าเว็บและเซิร์ฟเวอร์ใช้ที่อยู่เดียวกัน'
  if (error instanceof StatusError && error.status === 401) return 'รหัสผ่านไม่ถูกต้อง'
  if (error instanceof StatusError && error.status === 429) return 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองอีกครั้ง'
  return 'เข้าสู่ระบบไม่สำเร็จ ลองอีกครั้ง'
}

export function LoginPage() {
  const api = useApi()
  const { signIn, googleEnabled } = useSession()
  const [params, setParams] = useSearchParams()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  // The server adds ?login=failed when it returns from Google.
  const [message, setMessage] = useState(params.get('login') === 'failed' ? GOOGLE_FAILED : '')
  const field = useRef<HTMLInputElement>(null)

  const submit = async () => {
    if (!password) {
      setMessage('กรุณาใส่รหัสผ่าน')
      field.current?.focus()
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (params.has('login')) {
        params.delete('login')
        setParams(params, { replace: true })
      }
      await signIn(password) // this page goes away
    } catch (error) {
      setMessage(explain(error))
      setBusy(false)
      field.current?.focus()
    }
  }

  return (
    <div className="mx-auto max-w-md p-4 lg:pt-16">
      <div className="card appear p-5">
        <PageHeader title="เข้าสู่ระบบ" />
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void submit()
          }}
        >
          {/* Password managers expect a user name. */}
          <input type="text" name="username" autoComplete="username" value="owner" readOnly hidden />
          <div>
            <label htmlFor="password" className="mb-1 block font-semibold">
              รหัสผ่าน
            </label>
            <input
              ref={field}
              id="password"
              type="password"
              name="password"
              className="field"
              autoComplete="current-password"
              value={password}
              readOnly={busy}
              aria-invalid={message !== '' && message !== GOOGLE_FAILED}
              aria-describedby={message ? 'login-error' : undefined}
              onChange={(event) => {
                setPassword(event.target.value)
                setMessage('')
              }}
            />
          </div>
          {message && (
            <p id="login-error" role="alert" className="appear flex items-start gap-2 text-sm text-danger">
              <CircleAlert aria-hidden className="size-5 shrink-0" />
              {message}
            </p>
          )}
          <Button type="submit" busy={busy}>
            {busy ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </Button>
        </form>
        {googleEnabled && (
          <a href={api.googleLoginUrl()} className={buttonClass('secondary', 'mt-3 w-full')}>
            เข้าสู่ระบบด้วย Google
          </a>
        )}
      </div>
    </div>
  )
}
