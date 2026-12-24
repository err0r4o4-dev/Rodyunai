import { CarFront, History, MapPin, Settings } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useVehicles } from '../shared/state/vehicles'
import { LoadingLabel, NoServer, Skeleton } from '../shared/ui/states'

const MENU = [
  { to: '/', label: 'แผนที่', icon: MapPin },
  { to: '/history', label: 'ประวัติ', icon: History },
  { to: '/vehicles', label: 'รถของฉัน', icon: CarFront },
  { to: '/settings', label: 'ตั้งค่า', icon: Settings },
]

export function Layout() {
  const { needsServer } = useVehicles()
  const { pathname } = useLocation()
  return (
    <div className="flex h-dvh flex-col-reverse lg:flex-row">
      <nav
        aria-label="เมนูหลัก"
        className="shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:w-56 lg:border-t-0 lg:border-r lg:p-4"
      >
        <p className="hidden px-3 pt-2 pb-5 text-title font-semibold lg:block">RodYuNai</p>
        <ul className="grid grid-cols-4 gap-1 p-1 lg:flex lg:flex-col lg:p-0">
          {MENU.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-sm ' +
                  'transition-[background-color,color,scale] duration-150 ease-out motion-safe:active:scale-[0.97] ' +
                  'lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-base ' +
                  (isActive
                    ? 'bg-accent-soft font-semibold text-ink'
                    : 'text-ink-muted hover:bg-hover hover:text-ink active:bg-accent-soft')
                }
              >
                <Icon aria-hidden className="size-5 shrink-0" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Suspense
          fallback={
            <div className="h-full p-4">
              <LoadingLabel />
              <Skeleton className="h-full" />
            </div>
          }
        >
          {needsServer && pathname !== '/settings' ? (
            <div className="mx-auto max-w-xl p-4 lg:p-8">
              <NoServer />
            </div>
          ) : (
            <Outlet />
          )}
        </Suspense>
      </main>
    </div>
  )
}
