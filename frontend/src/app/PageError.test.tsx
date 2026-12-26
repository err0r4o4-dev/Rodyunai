import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockClient } from '../shared/api/mock'
import { App } from './App'

// Stands for a file that cannot be downloaded.
vi.mock('../features/history/HistoryPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(() => void vi.restoreAllMocks())

it('keeps the menu and offers a retry when a page cannot be downloaded', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}) // React reports the caught error
  render(
    <MemoryRouter initialEntries={['/history']}>
      <App api={createMockClient('normal', 0)} />
    </MemoryRouter>,
  )
  expect(await screen.findByText('โหลดหน้านี้ไม่สำเร็จ', {}, { timeout: 5000 })).toBeVisible()
  expect(screen.getByRole('button', { name: 'ลองอีกครั้ง' })).toBeEnabled()
  await userEvent.setup().click(screen.getByRole('link', { name: 'รถของฉัน' }))
  expect(await screen.findByRole('heading', { name: 'รถยนต์' })).toBeVisible()
  expect(screen.queryByText('โหลดหน้านี้ไม่สำเร็จ')).toBeNull()
})
