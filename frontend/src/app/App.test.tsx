import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Map as LeafletMap } from 'leaflet'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiClient } from '../shared/api/client'
import { createHttpClient, StatusError } from '../shared/api/http'
import { createMockClient } from '../shared/api/mock'
import { readServerUrl } from '../shared/lib/serverUrl'
import type { Location } from '../shared/types'
import { App } from './App'

function open(path: string, overrides: Partial<ApiClient> = {}, scenario?: 'empty' | 'error') {
  const api = { ...createMockClient(scenario, 0), ...overrides }
  render(
    <MemoryRouter initialEntries={[path]}>
      <App api={api} />
    </MemoryRouter>,
  )
  return { api, user: userEvent.setup() }
}

const location = (id: string, vehicleId: string, seenAt = new Date().toISOString()): Location => ({
  id,
  vehicleId,
  lat: 13.75,
  lng: 100.53,
  accuracyM: 35,
  seenAt,
  source: 'apple',
})

const LONG = { timeout: 5000 }

describe('shared states', () => {
  it.each(['/', '/history', '/vehicles'])('%s shows the empty state', async (path) => {
    open(path, {}, 'empty')
    expect(await screen.findByText('ยังไม่มีรถ', {}, LONG)).toBeVisible()
  })

  it.each(['/', '/history', '/vehicles'])('%s recovers after a failed load', async (path) => {
    const good = createMockClient('normal', 0)
    const listVehicles = vi.fn(good.listVehicles).mockRejectedValueOnce(new Error('down'))
    const { user } = open(path, { listVehicles })
    expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ', {}, LONG)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }))
    expect((await screen.findAllByText('มอเตอร์ไซค์', {}, LONG)).length).toBeGreaterThan(0)
    expect(screen.queryByText('โหลดข้อมูลไม่สำเร็จ')).toBeNull()
  })
})

describe('map', () => {
  it('shows a pin only for vehicles with a location, and warns about old data', async () => {
    open('/')
    const list = await screen.findByRole('region', { name: 'รถของฉัน' }, LONG)
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    expect(within(list).getByText('ยังไม่พบตำแหน่ง')).toBeInTheDocument()
    expect(within(list).getAllByText(/ข้อมูลเก่ากว่า 24 ชั่วโมง/)).toHaveLength(1)
    expect(document.querySelectorAll('[data-kind="pin"]')).toHaveLength(4)
    expect(screen.getByText('© OpenStreetMap contributors')).toBeInTheDocument()
  })

  it('keeps existing data when a refresh fails', async () => {
    const good = createMockClient('normal', 0)
    const listVehicles = vi.fn(good.listVehicles)
    const { user } = open('/', { listVehicles })
    const button = await screen.findByRole('button', { name: 'รีเฟรช' }, LONG)
    listVehicles.mockRejectedValueOnce(new Error('down'))
    await user.click(button)
    expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-kind="pin"]')).toHaveLength(4)
  })

  it('disables return-to-vehicle when the selected vehicle has no location', async () => {
    const { user } = open('/')
    const button = await screen.findByRole('button', { name: 'กลับไปที่รถ' }, LONG)
    expect(button).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /รถคันใหม่/ }))
    expect(button).toBeDisabled()
  })
})

describe('history', () => {
  it('shows the same number of points in the list and on the map, and links selection', async () => {
    const { user } = open('/history')
    await user.click(await screen.findByRole('radio', { name: '7 วัน' }, LONG))
    const items = await waitFor(() => {
      const found = screen.getAllByRole('button', { name: /แม่นยำประมาณ/ })
      expect(found.length).toBeGreaterThan(30)
      return found
    }, LONG)
    const points = document.querySelectorAll('[data-kind="point"]')
    expect(points).toHaveLength(items.length)
    await user.click(items[2]!)
    expect(document.querySelectorAll('[data-kind="point"][data-selected="true"]')).toHaveLength(1)
    await user.click(document.querySelectorAll('[data-kind="point"]')[0]!)
    expect(items[0]).toHaveAttribute('aria-pressed', 'true')
    expect(items[2]).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('เส้นประเชื่อมจุดตามเวลา ไม่ใช่เส้นทางจริง')).toBeInTheDocument()
  })

  it('ignores a slow response for the previously selected vehicle', async () => {
    let finishSlow: (locations: Location[]) => void = () => {}
    const getHistory: ApiClient['getHistory'] = (id) =>
      id === 'v1'
        ? new Promise((resolve) => (finishSlow = resolve))
        : Promise.resolve([location('fast', id)])
    const { user } = open('/history', { getHistory })
    await user.selectOptions(await screen.findByRole('combobox', {}, LONG), 'รถยนต์')
    await screen.findByRole('button', { name: /แม่นยำประมาณ/ })
    finishSlow([location('a', 'v1'), location('b', 'v1')])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.getAllByRole('button', { name: /แม่นยำประมาณ/ })).toHaveLength(1)
  })

  it('keeps the vehicle and range after an error, and shows the empty state', async () => {
    const getHistory = vi.fn<ApiClient['getHistory']>().mockRejectedValue(new Error('down'))
    const { user } = open('/history', { getHistory })
    await user.click(await screen.findByRole('radio', { name: '7 วัน' }, LONG))
    await screen.findByText('โหลดข้อมูลไม่สำเร็จ')
    expect(screen.getByRole('radio', { name: '7 วัน' })).toBeChecked()
    getHistory.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }))
    expect(await screen.findByText('ไม่พบตำแหน่งในช่วงนี้')).toBeVisible()
  })

  it('rejects a start date after the end date without calling the API', async () => {
    const getHistory = vi.fn<ApiClient['getHistory']>().mockResolvedValue([])
    const { user } = open('/history', { getHistory })
    await user.click(await screen.findByRole('radio', { name: 'กำหนดเอง' }, LONG))
    const end = screen.getByLabelText('วันสิ้นสุด')
    await user.clear(end)
    getHistory.mockClear()
    await user.type(end, '2020-01-01')
    expect(screen.getByText('วันเริ่มต้องไม่อยู่หลังวันสิ้นสุด')).toBeVisible()
    expect(getHistory).not.toHaveBeenCalled()
  })

  it('rejects a range longer than 31 days without calling the API', async () => {
    const getHistory = vi.fn<ApiClient['getHistory']>().mockResolvedValue([])
    const { user } = open('/history', { getHistory })
    await user.click(await screen.findByRole('radio', { name: 'กำหนดเอง' }, LONG))
    const start = screen.getByLabelText('วันเริ่มต้น')
    await user.clear(start)
    getHistory.mockClear()
    await user.type(start, '2020-01-01')
    expect(screen.getByText('เลือกได้ครั้งละไม่เกิน 31 วัน')).toBeVisible()
    expect(start).toHaveAttribute('aria-invalid', 'true')
    expect(getHistory).not.toHaveBeenCalled()
  })
})

describe('automatic refresh', () => {
  const minutePasses = () => act(() => vi.advanceTimersByTimeAsync(60_000))
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const points = () => screen.getAllByRole('button', { name: /แม่นยำประมาณ/ })

  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('shows a new location on the map page after one minute', async () => {
    const getLatest = vi.fn<ApiClient['getLatest']>((id) => Promise.resolve(location('old', id)))
    open('/', { getLatest })
    expect(await screen.findByText('แม่นยำประมาณ 35 ม.', {}, LONG)).toBeInTheDocument()
    getLatest.mockImplementation((id) => Promise.resolve({ ...location('new', id), accuracyM: 12 }))
    await minutePasses()
    expect(await screen.findByText('แม่นยำประมาณ 12 ม.')).toBeInTheDocument()
  })

  it('adds a new history point without moving the map', async () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const getHistory = vi.fn<ApiClient['getHistory']>().mockResolvedValue([location('a', 'v1')])
    open('/history', { getHistory })
    await screen.findByRole('button', { name: /แม่นยำประมาณ/ }, LONG)
    const fits = fitBounds.mock.calls.length
    expect(fits).toBeGreaterThan(0)
    getHistory.mockResolvedValue([location('b', 'v1'), location('a', 'v1')])
    await minutePasses()
    await waitFor(() => expect(points()).toHaveLength(2))
    expect(document.querySelectorAll('[data-kind="point"]')).toHaveLength(2)
    expect(fitBounds).toHaveBeenCalledTimes(fits)
  })

  it('keeps the history when an automatic refresh fails, then recovers', async () => {
    const getHistory = vi.fn<ApiClient['getHistory']>().mockResolvedValue([location('a', 'v1')])
    open('/history', { getHistory })
    await screen.findByRole('button', { name: /แม่นยำประมาณ/ }, LONG)
    getHistory.mockRejectedValue(new Error('down'))
    await minutePasses()
    expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ')).toBeInTheDocument()
    expect(points()).toHaveLength(1)
    getHistory.mockResolvedValue([location('a', 'v1')])
    await minutePasses()
    await waitFor(() => expect(screen.queryByText('โหลดข้อมูลไม่สำเร็จ')).toBeNull())
    expect(points()).toHaveLength(1)
  })

  it('pauses while the tab is hidden and catches up when it is shown', async () => {
    const good = createMockClient('normal', 0)
    const listVehicles = vi.fn(good.listVehicles)
    open('/', { listVehicles })
    await screen.findByRole('button', { name: 'รีเฟรช' }, LONG)
    const calls = listVehicles.mock.calls.length
    act(() => setHidden(true))
    await minutePasses()
    await minutePasses()
    expect(listVehicles).toHaveBeenCalledTimes(calls)
    await act(async () => setHidden(false))
    expect(listVehicles).toHaveBeenCalledTimes(calls + 1)
  })
})

describe('vehicles', () => {
  it('requires a name, then adds a vehicle that has never been seen', async () => {
    const { user } = open('/vehicles', {}, 'empty')
    await user.click(await screen.findByRole('button', { name: 'เพิ่มรถ' }))
    await user.click(screen.getByRole('button', { name: 'บันทึก' }))
    expect(screen.getByText('กรุณาใส่ชื่อรถ')).toBeInTheDocument()
    await user.type(screen.getByLabelText('ชื่อรถ'), 'เวสป้า')
    await user.click(screen.getByRole('button', { name: 'บันทึก' }))
    expect(await screen.findByText('บันทึกแล้ว')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'เวสป้า' })).toBeInTheDocument()
    expect(screen.getByText('ยังไม่พบตำแหน่ง')).toBeInTheDocument()
  })

  it('keeps form input when saving fails', async () => {
    const { user } = open('/vehicles', { updateVehicle: () => Promise.reject(new Error('down')) })
    await user.click(await screen.findByRole('button', { name: 'แก้ไข รถยนต์' }))
    const name = screen.getByLabelText('ชื่อรถ')
    await user.clear(name)
    await user.type(name, 'รถบ้าน')
    await user.click(screen.getByRole('button', { name: 'บันทึก' }))
    expect(await screen.findByText('บันทึกไม่สำเร็จ ลองอีกครั้ง')).toBeInTheDocument()
    expect(name).toHaveValue('รถบ้าน')
  })

  it('deletes only after confirmation', async () => {
    const { user } = open('/vehicles')
    await user.click(await screen.findByRole('button', { name: 'ลบ รถยนต์' }))
    const dialog = screen.getByRole('dialog', { name: 'ลบ รถยนต์?' })
    expect(within(dialog).getByText(/ประวัติตำแหน่งทั้งหมดของรถคันนี้จะถูกลบด้วย/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'รถยนต์' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'ลบ' }))
    expect(await screen.findByText('ลบแล้ว')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'รถยนต์' })).toBeNull()
  })
})

describe('settings', () => {
  it('applies and remembers the theme', async () => {
    const { user } = open('/settings')
    await user.click(screen.getByRole('radio', { name: 'สว่าง' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('rodyunai-theme')).toBe('light')
  })

  it('saves a healthy server and does not overwrite it with a bad one', async () => {
    const { user } = open('/settings')
    expect(screen.getByText('ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์')).toBeVisible()
    const input = screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai')
    await user.type(input, 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    expect(await screen.findByText('เชื่อมต่อแล้ว')).toBeVisible()
    for (const bad of ['https://down.invalid', 'not a url', 'ftp://example.com', 'http://example.com']) {
      await user.clear(input)
      await user.type(input, bad)
      await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
      expect(await screen.findByText('เชื่อมต่อไม่สำเร็จ ตรวจ URL แล้วลองอีกครั้ง')).toBeVisible()
      expect(localStorage.getItem('rodyunai-server-url')).toBe('https://example.com')
    }
  })
})

describe('login', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['/', '/history', '/vehicles'])('%s asks for a code and loads nothing', async (path) => {
    const listVehicles = vi.fn<ApiClient['listVehicles']>().mockResolvedValue([])
    open(path, { ...createMockClient('signed-out', 0), listVehicles })
    expect(await screen.findByRole('heading', { name: 'ใส่รหัส' })).toBeVisible()
    expect(listVehicles).not.toHaveBeenCalled()
  })

  it('explains a refused code, then opens the page that was asked for', async () => {
    const { user } = open('/vehicles', createMockClient('signed-out', 0))
    const submit = await screen.findByRole('button', { name: 'เข้าดู' })
    const field = screen.getByLabelText('รหัส')
    await user.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('กรุณาใส่รหัส')
    await user.type(field, 'wrong')
    await user.click(submit)
    expect(await screen.findByText('รหัสไม่ถูกต้องหรือถูกยกเลิกแล้ว')).toBeVisible()
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'made-up-code{Enter}')
    expect(await screen.findByRole('heading', { name: 'รถยนต์' })).toBeVisible()
  })

  it('tells when the browser refuses the cookie', async () => {
    const { user } = open('/', { getRole: () => Promise.resolve(null) })
    await user.type(await screen.findByLabelText('รหัส'), 'made-up-code{Enter}')
    expect(await screen.findByText(/เบราว์เซอร์ไม่บันทึกการเข้าใช้/)).toBeVisible()
  })

  it('retries after the session could not be read', async () => {
    const getRole = vi.fn<ApiClient['getRole']>().mockRejectedValueOnce(new Error('down')).mockResolvedValue('owner')
    const { user } = open('/vehicles', { getRole })
    await user.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }))
    expect(await screen.findByRole('heading', { name: 'รถยนต์' })).toBeVisible()
  })

  it('returns to the login page when the server ends the session, without old vehicles', async () => {
    localStorage.setItem('rodyunai-server-url', 'https://home.test')
    let accepted = true
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith('/session')) return Promise.resolve(Response.json({ role: accepted ? 'owner' : null }))
      if (url.endsWith('/login')) {
        accepted = true
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      if (!accepted) return Promise.resolve(Response.json({}, { status: 401 }))
      if (init?.method === 'GET' && url.endsWith('/vehicles'))
        return Promise.resolve(Response.json([{ id: 'a', name: 'รถบ้าน', type: 'car', color: '#2ACFB4' }]))
      return Promise.resolve(Response.json(null))
    })
    const { user } = open('/', createHttpClient(readServerUrl))
    const refresh = await screen.findByRole('button', { name: 'รีเฟรช' }, LONG)
    accepted = false
    await user.click(refresh)
    expect(await screen.findByRole('heading', { name: 'ใส่รหัส' })).toBeVisible()
    expect(screen.queryByText('รถบ้าน')).toBeNull()
    await user.type(screen.getByLabelText('รหัส'), 'made-up-code{Enter}')
    expect((await screen.findAllByText('รถบ้าน', {}, LONG)).length).toBeGreaterThan(0)
  })

  it('signs out from Settings, and stays signed in when that fails', async () => {
    const good = createMockClient('normal', 0)
    const logout = vi.fn(good.logout).mockRejectedValueOnce(new StatusError(500))
    const { user } = open('/settings', { ...good, logout })
    const button = await screen.findByRole('button', { name: 'ออกจากระบบ' })
    await user.click(button)
    expect(await screen.findByText('ออกจากระบบไม่สำเร็จ ลองอีกครั้ง')).toBeInTheDocument()
    await user.click(button)
    expect(await screen.findByRole('heading', { name: 'ใส่รหัส' })).toBeVisible()
  })

  it('keeps Settings open before login, without the sign-out button', async () => {
    open('/settings', createMockClient('signed-out', 0))
    expect(await screen.findByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'ออกจากระบบ' })).toBeNull()
  })
})

describe('codes of vehicles', () => {
  it('shows a viewer one vehicle without any way to change it', async () => {
    const { user } = open('/vehicles', createMockClient('signed-out', 0))
    await user.type(await screen.findByLabelText('รหัส'), 'viewer{Enter}')
    expect(await screen.findByRole('heading', { name: 'มอเตอร์ไซค์' })).toBeVisible()
    expect(screen.getAllByRole('listitem').filter((item) => item.className.includes('card'))).toHaveLength(1)
    expect(within(screen.getByRole('main')).queryAllByRole('button')).toHaveLength(0)
  })

  it('makes, copies, replaces, and cancels a code', async () => {
    const good = createMockClient('normal', 0)
    const createAccessCode = vi
      .fn<ApiClient['createAccessCode']>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce('AAAA-AAAA-AAAA-AAAA')
      .mockResolvedValueOnce('BBBB-BBBB-BBBB-BBBB')
    const { user } = open('/vehicles', { ...good, createAccessCode })
    await user.click(await screen.findByRole('button', { name: 'แชร์ รถยนต์' }))
    const dialog = screen.getByRole('dialog', { name: 'แชร์ รถยนต์' })
    expect(await within(dialog).findByText('ยังไม่มีรหัสสำหรับรถคันนี้')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'สร้างรหัส' }))
    expect(await within(dialog).findByText('สร้างรหัสไม่สำเร็จ ลองอีกครั้ง')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'สร้างรหัส' }))
    expect(await within(dialog).findByText('AAAA-AAAA-AAAA-AAAA')).toBeVisible()
    expect(createAccessCode).toHaveBeenLastCalledWith('v2')
    await user.click(within(dialog).getByRole('button', { name: 'คัดลอก' }))
    expect(await within(dialog).findByRole('button', { name: 'คัดลอกแล้ว' })).toBeVisible()
    expect(await navigator.clipboard.readText()).toBe('AAAA-AAAA-AAAA-AAAA')
    await user.click(within(dialog).getByRole('button', { name: 'สร้างรหัสใหม่' }))
    expect(await within(dialog).findByText('BBBB-BBBB-BBBB-BBBB')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'คัดลอก' })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'ยกเลิกรหัส' }))
    expect(await within(dialog).findByText('ยังไม่มีรหัสสำหรับรถคันนี้')).toBeVisible()
    expect(screen.queryByText('BBBB-BBBB-BBBB-BBBB')).toBeNull()
  })

  it('hides a code that may have been replaced when the answer is lost', async () => {
    const createAccessCode = vi
      .fn<ApiClient['createAccessCode']>()
      .mockResolvedValueOnce('AAAA-AAAA-AAAA-AAAA')
      .mockRejectedValueOnce(new Error('timeout'))
    const getAccessCode = vi
      .fn<ApiClient['getAccessCode']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue('2026-01-10T08:00:00Z')
    const { user } = open('/vehicles', { createAccessCode, getAccessCode })
    await user.click(await screen.findByRole('button', { name: 'แชร์ รถยนต์' }))
    await user.click(await screen.findByRole('button', { name: 'สร้างรหัส' }))
    await screen.findByText('AAAA-AAAA-AAAA-AAAA')
    await user.click(screen.getByRole('button', { name: 'สร้างรหัสใหม่' }))
    expect(await screen.findByText('สร้างรหัสไม่สำเร็จ ลองอีกครั้ง')).toBeVisible()
    expect(screen.queryByText('AAAA-AAAA-AAAA-AAAA')).toBeNull()
    expect(screen.queryByRole('button', { name: 'คัดลอก' })).toBeNull()
    expect(screen.getByText(/มีรหัสแล้ว สร้างเมื่อ/)).toBeVisible()
  })

  it('follows a change of role in another tab', async () => {
    const getRole = vi.fn<ApiClient['getRole']>().mockResolvedValue('owner')
    const good = createMockClient('normal', 0)
    const listVehicles = vi.fn(good.listVehicles)
    open('/vehicles', { getRole, listVehicles })
    await screen.findByRole('button', { name: 'แชร์ รถยนต์' })
    const returnToTab = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')))

    await returnToTab() // nothing changed, so nothing loads again
    expect(listVehicles).toHaveBeenCalledTimes(1)

    getRole.mockResolvedValue('viewer')
    listVehicles.mockImplementation(async () => (await good.listVehicles()).slice(0, 1))
    await returnToTab()
    expect(await screen.findByRole('heading', { name: 'มอเตอร์ไซค์' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'รถยนต์' })).toBeNull()
    expect(within(screen.getByRole('main')).queryAllByRole('button')).toHaveLength(0)

    getRole.mockRejectedValueOnce(new Error('down'))
    await returnToTab()
    expect(screen.getByRole('heading', { name: 'มอเตอร์ไซค์' })).toBeVisible()

    getRole.mockResolvedValue(null)
    await returnToTab()
    expect(await screen.findByLabelText('รหัส')).toBeVisible()
  })

  it('hides the code while typing unless asked', async () => {
    const { user } = open('/', createMockClient('signed-out', 0))
    const field = await screen.findByLabelText('รหัส')
    expect(field).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'แสดงรหัส' }))
    expect(field).toHaveAttribute('type', 'text')
    await user.type(field, 'wrong{Enter}')
    await screen.findByText('รหัสไม่ถูกต้องหรือถูกยกเลิกแล้ว')
    expect(field).toHaveAttribute('type', 'password')
  })

  it('does not show an old code when the dialog opens again', async () => {
    const { user } = open('/vehicles')
    const button = await screen.findByRole('button', { name: 'แชร์ รถยนต์' })
    await user.click(button)
    await user.click(await screen.findByRole('button', { name: 'สร้างรหัส' }))
    await screen.findByText('MADE-UPC0-DEF0-RT35')
    await user.click(within(screen.getByRole('dialog', { name: 'แชร์ รถยนต์' })).getByRole('button', { name: 'ปิด' }))
    await user.click(button)
    expect(await screen.findByText(/มีรหัสแล้ว สร้างเมื่อ/)).toBeVisible()
    expect(screen.queryByText('MADE-UPC0-DEF0-RT35')).toBeNull()
  })

  it('recovers when the code cannot be read', async () => {
    const getAccessCode = vi
      .fn<ApiClient['getAccessCode']>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(null)
    const { user } = open('/vehicles', { getAccessCode })
    await user.click(await screen.findByRole('button', { name: 'แชร์ รถยนต์' }))
    await user.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }))
    expect(await screen.findByText('ยังไม่มีรหัสสำหรับรถคันนี้')).toBeVisible()
  })
})

describe('server connection', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['/', '/history', '/vehicles'])('%s asks for a server before one is set', async (path) => {
    open(path, createHttpClient(readServerUrl))
    expect(await screen.findByText('ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์', {}, LONG)).toBeVisible()
    expect(screen.queryByText('โหลดข้อมูลไม่สำเร็จ')).toBeNull()
    expect(screen.getByRole('link', { name: 'ไปที่ตั้งค่า' })).toHaveAttribute('href', '/settings')
  })

  it('loads vehicles from a newly connected server', async () => {
    vi.stubGlobal('fetch', (url: string) => {
      if (url === 'https://home.test/api/health') return Promise.resolve(Response.json({ status: 'ok' }))
      if (url === 'https://home.test/api/session')
        return Promise.resolve(Response.json({ role: 'owner' }))
      if (url === 'https://home.test/api/vehicles')
        return Promise.resolve(Response.json([{ id: 'a', name: 'รถบ้าน', type: 'car', color: '#2ACFB4' }]))
      return Promise.resolve(Response.json(null))
    })
    const { user } = open('/settings', createHttpClient(readServerUrl))
    await user.type(screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai'), 'https://home.test')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    expect(await screen.findByText('เชื่อมต่อแล้ว')).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'รถของฉัน' }))
    expect(await screen.findByRole('heading', { name: 'รถบ้าน' })).toBeVisible()
  })

  it('drops a save that finishes after the server changed', async () => {
    const good = createMockClient('normal', 0)
    let finish: () => void = () => {}
    const createVehicle: ApiClient['createVehicle'] = (input) =>
      new Promise((resolve) => (finish = () => resolve({ ...input, id: 'late' })))
    const { user } = open('/vehicles', { ...good, createVehicle })
    await user.click(await screen.findByRole('button', { name: 'เพิ่มรถ' }))
    await user.type(screen.getByLabelText('ชื่อรถ'), 'รถจากเซิร์ฟเวอร์เก่า')
    await user.click(screen.getByRole('button', { name: 'บันทึก' }))
    // jsdom does not block the page behind a dialog.
    await user.click(screen.getByRole('link', { name: 'ตั้งค่า', hidden: true }))
    await user.type(screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai'), 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    await screen.findByText('เชื่อมต่อแล้ว')
    await act(async () => finish())
    await user.click(screen.getByRole('link', { name: 'รถของฉัน' }))
    expect(await screen.findByRole('heading', { name: 'รถยนต์' })).toBeVisible()
    expect(screen.queryByText('รถจากเซิร์ฟเวอร์เก่า')).toBeNull()
  })

  it('loads again when a delete finishes after reconnecting', async () => {
    const good = createMockClient('normal', 0)
    let finish: () => void = () => {}
    const deleteVehicle: ApiClient['deleteVehicle'] = (id) =>
      new Promise((resolve) => (finish = () => resolve(good.deleteVehicle(id))))
    const { user } = open('/vehicles', { ...good, deleteVehicle })
    await user.click(await screen.findByRole('button', { name: 'ลบ รถยนต์' }))
    await user.click(within(screen.getByRole('dialog', { name: 'ลบ รถยนต์?' })).getByRole('button', { name: 'ลบ' }))
    await user.click(screen.getByRole('link', { name: 'ตั้งค่า', hidden: true }))
    await user.type(screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai'), 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    await screen.findByText('เชื่อมต่อแล้ว')
    await user.click(screen.getByRole('link', { name: 'รถของฉัน' }))
    expect(await screen.findByRole('heading', { name: 'รถยนต์' })).toBeVisible()
    await act(async () => finish())
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'รถยนต์' })).toBeNull())
    expect(screen.getByRole('heading', { name: 'จักรยาน' })).toBeVisible()
  })

  it('does not lose a login that finishes after reconnecting', async () => {
    const good = createMockClient('signed-out', 0)
    let finish: () => void = () => {}
    const login: ApiClient['login'] = (password) =>
      new Promise((resolve) => (finish = () => resolve(good.login(password))))
    const { user } = open('/vehicles', { ...good, login })
    await user.type(await screen.findByLabelText('รหัส'), 'made-up-code{Enter}')
    await user.click(screen.getByRole('link', { name: 'ตั้งค่า' }))
    await user.type(screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai'), 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    await screen.findByText('เชื่อมต่อแล้ว')
    await act(async () => finish())
    expect(await screen.findByRole('button', { name: 'ออกจากระบบ' })).toBeVisible()
  })

  it('does not keep vehicles of the old server when the new one fails to load', async () => {
    const good = createMockClient('normal', 0)
    const listVehicles = vi.fn(good.listVehicles)
    const { user } = open('/vehicles', { listVehicles })
    await screen.findByRole('heading', { name: 'รถยนต์' })
    listVehicles.mockRejectedValue(new Error('down'))
    await user.click(screen.getByRole('link', { name: 'ตั้งค่า' }))
    await user.type(screen.getByLabelText('URL ของเซิร์ฟเวอร์ RodYuNai'), 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
    await screen.findByText('เชื่อมต่อแล้ว')
    await user.click(screen.getByRole('link', { name: 'รถของฉัน' }))
    expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'รถยนต์' })).toBeNull()
  })
})
