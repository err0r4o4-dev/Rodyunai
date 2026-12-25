import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApi } from '../api/context'
import type { Role } from '../api/client'
import { NoServerError } from '../api/http'
import { CookieError, SessionContext, type SessionStatus } from './session'

type Known = { status: SessionStatus; sessionId: number; role: Role | null }

const signedIn = (known: Known, role: Role): Known => ({
  status: 'signed-in',
  sessionId: known.sessionId + 1,
  role,
})

export function SessionProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const [known, setKnown] = useState<Known>({ status: 'checking', sessionId: 0, role: null })
  // An answer is ignored when a newer check started after it.
  const version = useRef(0)

  const load = useCallback(async () => {
    const current = ++version.current
    try {
      const role = await api.getRole()
      if (current !== version.current) return
      setKnown((old) => (role ? signedIn(old, role) : { ...old, status: 'signed-out' }))
    } catch (error) {
      if (current !== version.current) return
      setKnown((old) => ({ ...old, status: error instanceof NoServerError ? 'no-server' : 'failed' }))
    }
  }, [api])

  useEffect(() => {
    // State is only set after the request settles.
    void load()
    return api.onUnauthorized(() => setKnown((old) => ({ ...old, status: 'signed-out' })))
  }, [api, load])

  // Tabs share the cookie, so another one may have signed out or entered another code.
  const signedInNow = known.status === 'signed-in'
  useEffect(() => {
    if (!signedInNow) return
    const recheck = async () => {
      if (document.hidden) return
      const current = version.current
      const role = await api.getRole().catch(() => undefined) // keep what is known
      if (role === undefined || current !== version.current) return
      setKnown((old) => {
        if (old.status !== 'signed-in' || old.role === role) return old
        return role ? signedIn(old, role) : { ...old, status: 'signed-out' }
      })
    }
    const onVisible = () => void recheck()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [api, signedInNow])

  const check = useCallback(() => {
    setKnown((old) => ({ ...old, status: 'checking' }))
    return load()
  }, [load])

  const signIn = useCallback(
    async (code: string) => {
      const current = version.current
      await api.login(code)
      const role = await api.getRole()
      // The server may have changed meanwhile, so only a new answer is right.
      if (current !== version.current) return load()
      if (!role) throw new CookieError('The browser did not keep the session cookie')
      version.current += 1
      setKnown((old) => signedIn(old, role))
    },
    [api, load],
  )

  const signOut = useCallback(async () => {
    const current = version.current
    await api.logout()
    if (current !== version.current) return load()
    version.current += 1
    setKnown((old) => ({ ...old, status: 'signed-out' }))
  }, [api, load])

  const value = useMemo(() => ({ ...known, check, signIn, signOut }), [known, check, signIn, signOut])
  return <SessionContext value={value}>{children}</SessionContext>
}
