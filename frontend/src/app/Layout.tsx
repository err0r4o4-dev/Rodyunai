import { CarFront, CircleUserRound, History, LogOut, MapPin, Moon, Settings, Sun } from 'lucide-react'
import { Suspense, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { LoginPage } from '../features/login/LoginPage'
import { setTheme, useTheme } from '../shared/lib/theme'
import { useSession } from '../shared/state/session'
import { useSignOut } from '../shared/state/useSignOut'
import { BrandMark } from '../shared/ui/Brand'
import { Button, ICON_BUTTON } from '../shared/ui/Button'
import { ErrorNotice, LoadingLabel, NoServer, Skeleton } from '../shared/ui/states'

const MENU = [
  { to: '/', label: 'แผนที่', icon: MapPin },
  { to: '/history', label: 'ประวัติ', icon: History },
  { to: '/vehicles', label: 'รถของฉัน', icon: CarFront },
  { to: '/settings', label: 'ตั้งค่า', icon: Settings },
]

export function Layout() {
  const { pathname } = useLocation()
  return (
    <div className="flex h-dvh flex-col-reverse lg:flex-row">
      <div className="flex shrink-0 flex-col border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:w-60 lg:border-t-0 lg:border-r lg:pb-0">
        <p className="hidden h-16 items-center gap-3 px-5 text-lg font-semibold lg:flex">
          <BrandMark />
          RodYuNai
        </p>
        <nav aria-label="เมนูหลัก" className="lg:flex-1 lg:overflow-y-auto lg:px-3 lg:py-2">
          <ul className="grid grid-cols-4 gap-1 p-1 lg:flex lg:flex-col lg:p-0">
            {MENU.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-sm ' +
                    'transition-[background-color,color,scale] duration-150 ease-out motion-safe:active:scale-[0.97] ' +
                    'lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:pointer-fine:min-h-9 ' +
                    (isActive
                      ? 'bg-accent-soft font-semibold text-ink [&>svg]:text-accent'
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
        <SidebarFooter />
      </div>
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Suspense fallback={<LoadingPage />}>
          {/* Settings holds the server URL, which is needed before login. */}
          {pathname === '/settings' ? (
            <Outlet />
          ) : (
            <SignedInOnly>
              <Outlet />
            </SignedInOnly>
          )}
        </Suspense>
      </main>
    </div>
  )
}

/** Desktop only. Phones have the same two actions in Settings. */
function SidebarFooter() {
  const { status, role } = useSession()
  const theme = useTheme()
  const { busy, leave } = useSignOut()
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  const themeLabel = nextTheme === 'light' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด'
  const ThemeIcon = nextTheme === 'light' ? Sun : Moon
  const signedIn = status === 'signed-in'
  return (
    <div className="hidden items-center gap-1 border-t border-line p-3 lg:flex">
      {signedIn && (
        <p className="flex min-w-0 flex-1 items-center gap-2 px-2 text-sm text-ink-muted">
          <CircleUserRound aria-hidden className="size-5 shrink-0" />
          <span className="truncate">{role === 'owner' ? 'เจ้าของ' : 'ดูอย่างเดียว'}</span>
        </p>
      )}
      <Button
        variant="ghost"
        className={ICON_BUTTON}
        aria-label={themeLabel}
        title={themeLabel}
        onClick={() => setTheme(nextTheme)}
      >
        <ThemeIcon key={theme} aria-hidden className="appear size-5" />
      </Button>
      {signedIn && (
        <Button
          variant="ghost"
          className={ICON_BUTTON}
          aria-label="ออกจากระบบบนอุปกรณ์นี้"
          title="ออกจากระบบ"
          busy={busy}
          onClick={() => void leave()}
        >
          {!busy && <LogOut aria-hidden className="size-5" />}
        </Button>
      )}
    </div>
  )
}

function LoadingPage() {
  return (
    <div className="h-full p-4">
      <LoadingLabel />
      <Skeleton className="h-full" />
    </div>
  )
}

function SignedInOnly({ children }: { children: ReactNode }) {
  const { status, check } = useSession()
  switch (status) {
    case 'signed-in':
      return children
    case 'signed-out':
      return <LoginPage />
    case 'checking':
      return <LoadingPage />
    case 'no-server':
      return (
        <div className="mx-auto max-w-xl p-4 lg:p-8">
          <NoServer />
        </div>
      )
    case 'failed':
      return (
        <div className="mx-auto max-w-xl p-4 lg:p-8">
          <ErrorNotice onRetry={() => void check()} />
        </div>
      )
  }
}
