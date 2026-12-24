import { createContext, use } from 'react'

export type SessionStatus = 'checking' | 'no-server' | 'failed' | 'signed-out' | 'signed-in'

export type SessionState = {
  status: SessionStatus
  /** Changes with every new session, so data of an earlier one can be dropped. */
  sessionId: number
  googleEnabled: boolean
  /** Asks the server again. Used after an error and after the server changes. */
  check: () => Promise<void>
  /** Rejects when the server refuses the password or the browser refuses the cookie. */
  signIn: (password: string) => Promise<void>
  signOut: () => Promise<void>
}

/** The password was right, but the browser did not keep the session cookie. */
export class CookieError extends Error {}

export const SessionContext = createContext<SessionState | null>(null)

export function useSession(): SessionState {
  const state = use(SessionContext)
  if (!state) throw new Error('SessionContext is missing')
  return state
}
