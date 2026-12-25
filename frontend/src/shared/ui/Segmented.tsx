import type { ReactNode } from 'react'

type Props<T extends string> = {
  label: string
  name: string
  value: T
  options: { value: T; label: string; icon?: ReactNode }[]
  onChange: (value: T) => void
  className?: string
}

/** Radio group styled as one segmented control. Arrow keys work natively. */
export function Segmented<T extends string>({ label, name, value, options, onChange, className = '' }: Props<T>) {
  return (
    <fieldset className={`flex gap-0.5 rounded-lg border border-line bg-canvas p-0.5 ${className}`}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="segment">
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {option.icon}
          {option.label}
        </label>
      ))}
    </fieldset>
  )
}
