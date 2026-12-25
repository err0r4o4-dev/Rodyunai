import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiClient } from '../shared/api/client'
import { StatusError } from '../shared/api/http'
import { createMockClient } from '../shared/api/mock'
import { App } from './App'

function open(path: string, api: ApiClient) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App api={api} />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

const resetTheme = () => {
  document.documentElement.dataset.theme = 'dark'
}

describe('sidebar account area', () => {
  beforeEach(resetTheme)
  afterEach(resetTheme)

  it('switches the theme together with the Settings page', async () => {
    const user = open('/settings', createMockClient('normal', 0))
    expect(screen.getByRole('radio', { name: 'มืด' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนเป็นธีมสว่าง' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('rodyunai-theme')).toBe('light')
    expect(screen.getByRole('radio', { name: 'สว่าง' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'มืด' }))
    expect(screen.getByRole('button', { name: 'เปลี่ยนเป็นธีมสว่าง' })).toBeInTheDocument()
  })

  it('signs out, and shows a failure as an error', async () => {
    const good = createMockClient('normal', 0)
    const logout = vi.fn(good.logout).mockRejectedValueOnce(new StatusError(500))
    const user = open('/vehicles', { ...good, logout })
    expect(await screen.findByText('เจ้าของ')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'ออกจากระบบบนอุปกรณ์นี้' })
    await user.click(button)
    expect((await screen.findByText('ออกจากระบบไม่สำเร็จ ลองอีกครั้ง')).closest('[data-tone]')).toHaveAttribute(
      'data-tone',
      'error',
    )
    await user.click(button)
    expect(await screen.findByRole('heading', { name: 'ใส่รหัส' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'ออกจากระบบบนอุปกรณ์นี้' })).toBeNull()
  })

  it('names the role of someone who entered the code of a vehicle', async () => {
    open('/vehicles', createMockClient('viewer', 0))
    expect(await screen.findByText('ดูอย่างเดียว')).toBeInTheDocument()
  })
})
