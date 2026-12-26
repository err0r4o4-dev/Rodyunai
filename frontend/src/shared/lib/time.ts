const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const TIME_ZONE = 'Asia/Bangkok'

export type RangePreset = 'today' | 'week' | 'custom'
/** Calendar dates in Asia/Bangkok, formatted as YYYY-MM-DD. */
export type CustomRange = { start: string; end: string }

export function relativeTime(iso: string, now: number): string {
  const elapsed = now - new Date(iso).getTime()
  if (elapsed < MINUTE) return 'ไม่ถึง 1 นาทีที่แล้ว'
  return `${durationText(elapsed)}ที่แล้ว`
}

/** Rounds down to whole minutes, hours, or days. */
export function durationText(ms: number): string {
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} นาที`
  if (ms < DAY) return `${Math.floor(ms / HOUR)} ชั่วโมง`
  return `${Math.floor(ms / DAY)} วัน`
}

export const isOld = (iso: string, now: number) => now - new Date(iso).getTime() > DAY

const fullFormat = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const clockFormat = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const dayFormat = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const dateKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export const formatFull = (iso: string) => `${fullFormat.format(new Date(iso))} น.`
export const formatClock = (iso: string) => clockFormat.format(new Date(iso))
export const formatDay = (iso: string) => dayFormat.format(new Date(iso))
export const bangkokDate = (time: number) => dateKeyFormat.format(time)

// Thailand has no daylight saving time, so every day is exactly 24 hours.
const startOfDay = (date: string, offsetDays = 0) =>
  new Date(new Date(`${date}T00:00:00+07:00`).getTime() + offsetDays * DAY).toISOString()

export const isRangeInvalid = ({ start, end }: CustomRange) => start > end

/** The API accepts at most this many days, counting both the start and end dates. */
export const MAX_RANGE_DAYS = 31

export function isRangeTooLong({ start, end }: CustomRange) {
  const days = (Date.parse(end) - Date.parse(start)) / DAY + 1
  // Browsers let people type years that do not parse. NaN must count as too long.
  return !(days <= MAX_RANGE_DAYS)
}

/** Returns a half-open range: from <= seenAt < to. */
export function dateRange(preset: RangePreset, today: string, custom?: CustomRange) {
  if (preset === 'custom' && custom) {
    return { from: startOfDay(custom.start), to: startOfDay(custom.end, 1) }
  }
  return { from: startOfDay(today, preset === 'week' ? -6 : 0), to: startOfDay(today, 1) }
}
