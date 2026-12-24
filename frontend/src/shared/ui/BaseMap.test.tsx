import { act, fireEvent, render, screen } from '@testing-library/react'
import { TileLayer, type Map as LeafletMap } from 'leaflet'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BaseMap } from './BaseMap'

const tiles = () => [...document.querySelectorAll<HTMLImageElement>('img.leaflet-tile')]
const failTiles = () => tiles().forEach((tile) => fireEvent.error(tile))
const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000))

function open() {
  const map = createRef<LeafletMap>()
  render(
    <BaseMap ref={map} label="แผนที่" center={[13.75, 100.53]} zoom={14}>
      {null}
    </BaseMap>,
  )
  return map
}

describe('tile server protection', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('loads tiles only after the map stops moving', () => {
    const map = open()
    const layers: TileLayer[] = []
    map.current!.eachLayer((layer) => void (layer instanceof TileLayer && layers.push(layer)))
    expect(layers).toHaveLength(1)
    expect(layers[0]!.options).toMatchObject({ updateWhenIdle: true, updateWhenZooming: false })
  })

  it('makes each retry wait longer after the tiles fail', () => {
    open()
    expect(tiles().length).toBeGreaterThan(0)
    failTiles()
    expect(screen.getByText('โหลดภาพแผนที่ไม่สำเร็จ')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'รอสักครู่' })).toBeDisabled()
    wait(14)
    expect(screen.getByRole('button', { name: 'รอสักครู่' })).toBeDisabled()
    wait(1)
    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }))
    expect(screen.queryByText('โหลดภาพแผนที่ไม่สำเร็จ')).toBeNull()

    failTiles()
    wait(29)
    expect(screen.getByRole('button', { name: 'รอสักครู่' })).toBeDisabled()
    wait(1)
    expect(screen.getByRole('button', { name: 'ลองอีกครั้ง' })).toBeEnabled()
  })
})
