import { CircleCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ToastContext } from './toast'

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const [visible, setVisible] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const show = useCallback((text: string) => {
    clearTimeout(timer.current)
    setMessage(text)
    setVisible(true)
    timer.current = setTimeout(() => setVisible(false), 4000)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <ToastContext value={show}>
      {children}
      {/* Stays mounted so screen readers announce changes and the exit can animate. */}
      <div role="status" className="toast" data-visible={visible}>
        {message && (
          <>
            <CircleCheck aria-hidden className="size-5 shrink-0 text-accent" />
            {message}
          </>
        )}
      </div>
    </ToastContext>
  )
}
