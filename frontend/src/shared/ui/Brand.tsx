export function BrandMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <path d="M16 6a7.5 7.5 0 0 0-7.5 7.5C8.5 19 16 26.5 16 26.5S23.5 19 23.5 13.5A7.5 7.5 0 0 0 16 6Z" className="fill-on-accent" />
      <circle cx="16" cy="13.5" r="2.8" className="fill-accent" />
    </svg>
  )
}
