import { expect, it } from 'vitest'
import type { Location } from '../../shared/types'
import { returnLabels } from './gaps'

const at = (id: string, seenAt: string): Location => ({
  id,
  vehicleId: 'v1',
  lat: 13.75,
  lng: 100.53,
  accuracyM: 35,
  seenAt,
  source: 'apple',
})

it('labels the first point after at least 6 hours without any', () => {
  const locations = [
    at('d', '2026-01-10T12:30:00Z'),
    at('c', '2026-01-10T12:00:00Z'),
    at('b', '2026-01-10T06:00:00Z'),
    at('a', '2026-01-10T00:00:01Z'),
  ]
  expect([...returnLabels(locations, undefined)]).toEqual([['c', 'พบอีกครั้งหลังหายไป 6 ชั่วโมง']])
})

it('compares the oldest point with the last one before the range', () => {
  const locations = [at('b', '2026-01-10T01:00:00Z')]
  expect(returnLabels(locations, at('a', '2026-01-07T23:00:00Z')).get('b')).toBe('พบอีกครั้งหลังหายไป 2 วัน')
  expect(returnLabels(locations, at('a', '2026-01-10T00:00:00Z')).size).toBe(0)
})

it('does not claim a return when nothing was found before the range', () => {
  expect(returnLabels([at('a', '2026-01-10T01:00:00Z')], null).get('a')).toBe('จุดแรกในรอบกว่า 7 วัน')
})

it('says nothing about the oldest point while the time before it is unknown', () => {
  expect(returnLabels([at('a', '2026-01-10T01:00:00Z')], undefined).size).toBe(0)
  expect(returnLabels([], null).size).toBe(0)
})
