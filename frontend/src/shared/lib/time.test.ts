import { describe, expect, it } from 'vitest'
import { bangkokDate, dateRange, isOld, isRangeInvalid, isRangeTooLong, relativeTime } from './time'

const at = (iso: string) => new Date(iso).getTime()

describe('relativeTime', () => {
  const now = at('2026-01-10T12:00:00Z')
  it.each([
    ['2026-01-10T11:59:40Z', 'ไม่ถึง 1 นาทีที่แล้ว'],
    ['2026-01-10T12:00:30Z', 'ไม่ถึง 1 นาทีที่แล้ว'],
    ['2026-01-10T11:48:00Z', '12 นาทีที่แล้ว'],
    ['2026-01-10T11:00:00Z', '1 ชั่วโมงที่แล้ว'],
    ['2026-01-08T11:00:00Z', '2 วันที่แล้ว'],
  ])('%s', (iso, text) => expect(relativeTime(iso, now)).toBe(text))
})

it('treats data as old only after more than 24 hours', () => {
  const now = at('2026-01-10T12:00:00Z')
  expect(isOld('2026-01-09T12:00:00Z', now)).toBe(false)
  expect(isOld('2026-01-09T11:59:59Z', now)).toBe(true)
})

it('uses the Bangkok date even when UTC is still on the previous day', () => {
  expect(bangkokDate(at('2026-01-09T17:00:00Z'))).toBe('2026-01-10')
  expect(bangkokDate(at('2026-01-09T16:59:59Z'))).toBe('2026-01-09')
})

describe('dateRange', () => {
  it('covers one Bangkok day for today', () => {
    expect(dateRange('today', '2026-01-10')).toEqual({
      from: '2026-01-09T17:00:00.000Z',
      to: '2026-01-10T17:00:00.000Z',
    })
  })
  it('covers today and the previous 6 days, across a year boundary', () => {
    expect(dateRange('week', '2026-01-03')).toEqual({
      from: '2025-12-27T17:00:00.000Z',
      to: '2026-01-03T17:00:00.000Z',
    })
  })
  it('includes both the start and end dates of a custom range', () => {
    expect(dateRange('custom', '2026-01-10', { start: '2026-01-01', end: '2026-01-02' })).toEqual({
      from: '2025-12-31T17:00:00.000Z',
      to: '2026-01-02T17:00:00.000Z',
    })
  })
  it('rejects a start after the end but allows the same day', () => {
    expect(isRangeInvalid({ start: '2026-01-02', end: '2026-01-01' })).toBe(true)
    expect(isRangeInvalid({ start: '2026-01-02', end: '2026-01-02' })).toBe(false)
  })
  it('allows up to 31 days including both ends', () => {
    expect(isRangeTooLong({ start: '2026-01-01', end: '2026-01-31' })).toBe(false)
    expect(isRangeTooLong({ start: '2026-01-01', end: '2026-02-01' })).toBe(true)
  })
  it('treats a year the browser cannot parse as too long', () => {
    expect(isRangeTooLong({ start: '2026-01-01', end: '20260-01-01' })).toBe(true)
  })
})
