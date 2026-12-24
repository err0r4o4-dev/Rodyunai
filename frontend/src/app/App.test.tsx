import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiClient } from '../shared/api/client'
import { createHttpClient } from '../shared/api/http'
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
    for (const bad of ['https://down.invalid', 'not a url', 'ftp://example.com']) {
      await user.clear(input)
      await user.type(input, bad)
      await user.click(screen.getByRole('button', { name: 'เชื่อมต่อ' }))
      expect(await screen.findByText('เชื่อมต่อไม่สำเร็จ ตรวจ URL แล้วลองอีกครั้ง')).toBeVisible()
      expect(localStorage.getItem('rodyunai-server-url')).toBe('https://example.com')
    }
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
