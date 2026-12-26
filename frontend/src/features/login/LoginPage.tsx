import { CircleAlert, Eye, EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { StatusError } from '../../shared/api/http'
import { CookieError, useSession } from '../../shared/state/session'
import { BrandMark } from '../../shared/ui/Brand'
import { Button } from '../../shared/ui/Button'

function explain(error: unknown): string {
  if (error instanceof CookieError)
    return 'เบราว์เซอร์ไม่บันทึกการเข้าใช้ ตรวจว่าเว็บและเซิร์ฟเวอร์ใช้ที่อยู่เดียวกัน'
  if (error instanceof StatusError && error.status === 401) return 'รหัสไม่ถูกต้องหรือถูกยกเลิกแล้ว'
  return 'เข้าใช้ไม่สำเร็จ ลองอีกครั้ง'
}

export function LoginPage() {
  const { signIn } = useSession()
  const [code, setCode] = useState('')
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const field = useRef<HTMLInputElement>(null)

  const submit = async () => {
    if (!code.trim()) {
      setMessage('กรุณาใส่รหัส')
      field.current?.focus()
      return
    }
    setBusy(true)
    setShown(false) // browsers may remember what was sent from a plain text field
    setMessage('')
    try {
      await signIn(code) // this page usually goes away
    } catch (error) {
      setMessage(explain(error))
      field.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto grid min-h-full max-w-sm content-center p-4 sm:max-w-md">
      <div className="card appear p-6 sm:p-8">
        <title>ใส่รหัส | RodYuNai</title>
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="mb-4 size-12" />
          <h1 className="text-title font-semibold">ใส่รหัส</h1>
          <p className="text-sm text-ink-muted">เพื่อดูตำแหน่งที่พบรถล่าสุด</p>
        </div>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) void submit()
          }}
        >
          <div>
            <label htmlFor="code" className="mb-1 block font-semibold">
              รหัส
            </label>
            <div className="relative">
              <input
                ref={field}
                id="code"
                name="code"
                type={shown ? 'text' : 'password'}
                className={`field pr-12 placeholder:text-ink-muted ${shown ? 'uppercase' : ''}`}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                autoComplete="current-password"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={code}
                readOnly={busy}
                aria-invalid={message !== ''}
                aria-describedby={message ? 'login-error' : 'login-hint'}
                onChange={(event) => {
                  setCode(event.target.value)
                  setMessage('')
                }}
              />
              <Button
                variant="ghost"
                className="absolute inset-y-0 right-0 w-11 px-0!"
                aria-label={shown ? 'ซ่อนรหัส' : 'แสดงรหัส'}
                disabled={busy}
                onClick={() => setShown(!shown)}
              >
                {shown ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
              </Button>
            </div>
            <p id="login-hint" className="mt-1 text-sm text-ink-muted">
              ใช้รหัสเจ้าของ หรือรหัสของรถที่ได้รับมา
            </p>
          </div>
          {message && (
            <p id="login-error" role="alert" className="appear flex items-start gap-2 text-sm text-danger">
              <CircleAlert aria-hidden className="size-5 shrink-0" />
              {message}
            </p>
          )}
          <Button type="submit" busy={busy}>
            {busy ? 'กำลังตรวจรหัส...' : 'เข้าดู'}
          </Button>
        </form>
      </div>
    </div>
  )
}
