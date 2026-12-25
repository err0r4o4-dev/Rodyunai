import { LoaderCircle } from 'lucide-react'
import type { ButtonHTMLAttributes, Ref } from 'react'

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-semibold whitespace-nowrap no-underline pointer-fine:min-h-9 pointer-fine:px-3.5 ' +
  'transition-[background-color,color,border-color,opacity,scale] duration-150 ease-out ' +
  'motion-safe:active:not-disabled:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:not-disabled:bg-accent-hover active:not-disabled:bg-accent-hover',
  secondary:
    'border border-line bg-panel text-ink hover:not-disabled:bg-hover active:not-disabled:bg-accent-soft',
  danger: 'bg-danger text-on-accent hover:not-disabled:bg-danger-hover active:not-disabled:bg-danger-hover',
  ghost: 'text-ink-muted hover:not-disabled:text-ink hover:not-disabled:bg-hover active:not-disabled:bg-accent-soft',
}

/** Square button that only holds an icon. It needs an aria-label. */
export const ICON_BUTTON = 'w-11 shrink-0 px-0! pointer-fine:w-9'

export type ButtonVariant = keyof typeof VARIANTS

export const buttonClass = (variant: ButtonVariant = 'primary', extra = '') =>
  `${BASE} ${VARIANTS[variant]} ${extra}`

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  busy?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant, busy = false, className, disabled, children, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(variant, className)}
    >
      {busy && <LoaderCircle aria-hidden className="spinner size-5" />}
      {children}
    </button>
  )
}
