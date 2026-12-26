import { Component, type ReactNode } from 'react'
import { ErrorNotice } from '../shared/ui/states'

/**
 * Keeps the menu usable when a page cannot be downloaded or breaks. Only a reload downloads the
 * file again, because React remembers the failed attempt.
 */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="mx-auto max-w-xl p-4 lg:p-8">
        <ErrorNotice message="โหลดหน้านี้ไม่สำเร็จ" onRetry={() => location.reload()} />
      </div>
    )
  }
}
