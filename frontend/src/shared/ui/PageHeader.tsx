import type { ReactNode } from 'react'

type Props = { title: string; description?: string; children?: ReactNode }

export function PageHeader({ title, description, children }: Props) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4 lg:mb-6 lg:pb-5">
      <title>{`${title} | RodYuNai`}</title>
      <div className="min-w-0">
        <h1 tabIndex={-1} className="text-title font-semibold outline-none">
          {title}
        </h1>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
      {children}
    </header>
  )
}
