import type { ReactNode } from 'react'

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-5 flex min-h-11 flex-wrap items-center justify-between gap-3">
      <title>{`${title} | RodYuNai`}</title>
      <h1 tabIndex={-1} className="text-title font-semibold outline-none">
        {title}
      </h1>
      {children}
    </header>
  )
}
