import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button, ICON_BUTTON } from './Button'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  /** Blocks closing while a request is running. */
  locked?: boolean
  children: ReactNode
}

/** Native modal dialog: it traps focus and returns it to the opener when closed. */
export function Dialog({ open, onClose, title, locked = false, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const pressedOutside = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  // A submit button loses focus when it is disabled, so Escape may not reach the dialog.
  // Chrome also lets a second Escape skip the cancel event. Stop the key itself while locked.
  useEffect(() => {
    if (!open || !locked) return
    const stop = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    document.addEventListener('keydown', stop, true)
    return () => document.removeEventListener('keydown', stop, true)
  }, [open, locked])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="dialog"
      onCancel={(event) => {
        if (locked) event.preventDefault()
      }}
      onClose={onClose}
      // Dragging out of the dialog, such as to select text, also ends in a click on this element.
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedOutside.current && !locked) onClose()
      }}
    >
      <div className="p-5 lg:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="pt-2 text-lg pointer-fine:pt-1 font-semibold wrap-anywhere">
            {title}
          </h2>
          <Button variant="ghost" className={`-mr-2 ${ICON_BUTTON}`} aria-label="ปิด" disabled={locked} onClick={onClose}>
            <X aria-hidden className="size-5" />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
