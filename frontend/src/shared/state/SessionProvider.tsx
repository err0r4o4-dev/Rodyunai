import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApi } from '../api/context'
import { NoServerError } from '../api/http'
import { CookieError, SessionContext, type SessionStatus } from './session'

type Known = { status: SessionStatus; sessionId: number; googleEnabled: boolean }

const signedIn = (known: Known, googleEnabled: boolean): Known => ({
  status: 'signed-in',
  sessionId: known.sessionId + 1,
  googleEnabled,
})

export function SessionProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const [known, setKnown] = useState<Known>({ status: 'checking', sessionId: 0, googleEnabled: false })
  // An answer is ignored when a newer check started after it.
  const version = useRef(0)

  const load = useCallback(async () => {
    const current = ++version.current
    try {
      const { authenticated, googleEnabled } = await api.getSession()
      if (current !== version.current) return
      setKnown((old) =>
        authenticated ? signedIn(old, googleEnabled) : { ...old, status: 'signed-out', googleEnabled },
      )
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

  const check = useCallback(() => {
    setKnown((old) => ({ ...old, status: 'checking' }))
    return load()
  }, [load])

  const signIn = useCallback(
    async (password: string) => {
      const current = version.current
      await api.login(password)
      const { authenticated, googleEnabled } = await api.getSession()
      // The server may have changed meanwhile, so only a new answer is right.
      if (current !== version.current) return load()
      if (!authenticated) throw new CookieError('The browser did not keep the session cookie')
      version.current += 1
      setKnown((old) => signedIn(old, googleEnabled))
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
