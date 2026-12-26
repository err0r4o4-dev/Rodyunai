import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApi } from '../api/context'
import type { Role } from '../api/client'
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

  /** Resolves to the role the server knows, or null when there is none or it cannot be read. */
  const load = useCallback((): Promise<Role | null> => {
    const current = ++version.current
    return api.getRole().then(
      (role) => {
        if (current === version.current)
          setKnown((old) => (role ? signedIn(old, role) : { ...old, status: 'signed-out' }))
        return role
      },
      () => {
        if (current === version.current) setKnown((old) => ({ ...old, status: 'failed' }))
        return null
      },
    )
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

  const check = useCallback(async () => {
    setKnown((old) => ({ ...old, status: 'checking' }))
    await load()
  }, [load])

  const signIn = useCallback(
    async (code: string) => {
      const current = version.current
      await api.login(code)
      const role = await api.getRole()
      // A late sign-out may have finished meanwhile, so only a new answer is right.
      if (current !== version.current) {
        if (!(await load())) throw new Error('A sign-out ended the new session')
        return
      }
      if (!role) throw new CookieError('The browser did not keep the session cookie')
      version.current += 1
      setKnown((old) => signedIn(old, role))
    },
    [api, load],
  )

  const signOut = useCallback(async () => {
    const current = version.current
    await api.logout()
    if (current !== version.current) {
      await load()
      return
    }
    version.current += 1
    setKnown((old) => ({ ...old, status: 'signed-out' }))
  }, [api, load])

  const value = useMemo(() => ({ ...known, check, signIn, signOut }), [known, check, signIn, signOut])
  return <SessionContext value={value}>{children}</SessionContext>
}
