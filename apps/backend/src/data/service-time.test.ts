import { DateTime } from 'luxon'
import { afterEach, expect, test, vi } from 'vitest'
import { ServiceTime } from './service-time.ts'

const at = (iso: string) => ServiceTime.fromDate(new Date(iso))

afterEach(() => {
  vi.useRealTimers()
})

test('a service day runs from 06:00 to 06:00 Europe/Istanbul, named after the date it starts on', () => {
  expect(at('2026-10-09T06:00:00+03:00').day).toBe('2026-10-09')
  expect(at('2026-10-09T23:59:59+03:00').day).toBe('2026-10-09')
  expect(at('2026-10-10T00:30:00+03:00').day).toBe('2026-10-09')
  expect(at('2026-10-10T05:59:59.999+03:00').day).toBe('2026-10-09')
  expect(at('2026-10-10T06:00:00+03:00').day).toBe('2026-10-10')
})

test('the night after the last day of a year belongs to that year', () => {
  expect(at('2027-01-01T00:30:00+03:00').day).toBe('2026-12-31')
})

test("06:00 is Istanbul's, whatever zone the moment was written in", () => {
  expect(at('2026-10-09T02:59:59Z').day).toBe('2026-10-08')
  expect(at('2026-10-09T03:00:00Z').day).toBe('2026-10-09')

  // 23:30 on the 9th in New York is 06:30 on the 10th in Istanbul.
  const newYork = DateTime.fromISO('2026-10-09T23:30:00', { zone: 'America/New_York' })
  expect(ServiceTime.fromLuxon(newYork)).toMatchObject({ day: '2026-10-10', seconds: 1800 })
})

test('seconds are counted from 06:00, so 00:30 comes after 23:50', () => {
  const [nine, tenToMidnight, halfPastMidnight] = [
    at('2026-10-09T09:00:00+03:00'),
    at('2026-10-09T23:50:00+03:00'),
    at('2026-10-10T00:30:00+03:00'),
  ]

  expect(at('2026-10-09T06:00:00+03:00').seconds).toBe(0)
  expect(nine.seconds).toBe(10800)
  expect(tenToMidnight.seconds).toBe(64200)
  expect(halfPastMidnight.seconds).toBe(66600)
  expect(nine < tenToMidnight && tenToMidnight < halfPastMidnight).toBe(true)
})

test('a moment keeps its seconds and its milliseconds', () => {
  const moment = new Date('2026-10-09T09:00:07.345+03:00')
  const time = ServiceTime.fromDate(moment)

  expect(time.seconds).toBe(10807.345)
  expect(time.toDate()).toEqual(moment)
  expect(ServiceTime.on('2026-10-09', 10807.345)).toEqual(time)
  expect(ServiceTime.on('2026-10-09', 10800).plus(7.345)).toEqual(time)
  expect(time.diff(ServiceTime.on('2026-10-09', 10800))).toBe(7.345)
})

test('every millisecond comes back as it went in', () => {
  const nine = new Date('2026-10-09T09:00:00+03:00').getTime()
  // 2,000 moments 4,177 ms apart: over two hours, with every millisecond ending among them.
  const changed = Array.from({ length: 2000 }, (_, i) => nine + i * 4177).filter((ms) => {
    const time = ServiceTime.fromDate(new Date(ms))
    const again = ServiceTime.on(time.day, time.seconds)
    return time.toDate().getTime() !== ms || again.seconds !== time.seconds || time.valueOf() !== ms
  })

  expect(changed).toEqual([])
})

test('now is the present moment', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-10T00:30:00+03:00'))

  expect(ServiceTime.now()).toEqual(ServiceTime.on('2026-10-09', 66600))
})

test('on places seconds on a service day, and the moment can be had back', () => {
  const time = ServiceTime.on('2026-10-09', 66600)

  expect(time).toMatchObject({ day: '2026-10-09', seconds: 66600 })
  expect(time.toDate()).toEqual(new Date('2026-10-10T00:30:00+03:00'))
  expect(time.toLuxon().toISO()).toBe('2026-10-10T00:30:00.000+03:00')
  expect(ServiceTime.fromDate(time.toDate())).toEqual(time)
})

test('seconds outside the day land on the service day they belong to', () => {
  expect(ServiceTime.on('2026-10-09', 86700)).toMatchObject({ day: '2026-10-10', seconds: 300 })
  expect(ServiceTime.on('2026-10-09', -180)).toMatchObject({ day: '2026-10-08', seconds: 86220 })
})

test("a day that isn't a real YYYY-MM-DD is refused", () => {
  expect(ServiceTime.isDay('2026-10-07')).toBe(true)
  expect(ServiceTime.isDay('2026-10-7')).toBe(false)
  expect(ServiceTime.isDay('2026-02-30')).toBe(false)
  expect(() => ServiceTime.on('2026-10-7', 0)).toThrow('"2026-10-7" is not a service day')
  expect(() => ServiceTime.on('2026-02-30', 0)).toThrow('"2026-02-30" is not a service day')
})

test('it is a weekend by the date its service day starts on', () => {
  // Friday night, though Saturday on the calendar.
  expect(at('2026-10-10T00:30:00+03:00').isWeekend).toBe(false)
  expect(at('2026-10-10T06:00:00+03:00').isWeekend).toBe(true)
  // Sunday night, though Monday on the calendar.
  expect(at('2026-10-12T01:00:00+03:00').isWeekend).toBe(true)
  expect(at('2026-10-12T06:00:00+03:00').isWeekend).toBe(false)
})

test('diff is the seconds from another service time to this one', () => {
  const tenToMidnight = ServiceTime.on('2026-10-09', 64200)
  const halfPastMidnight = ServiceTime.on('2026-10-09', 66600)

  expect(halfPastMidnight.diff(tenToMidnight)).toBe(40 * 60)
  expect(tenToMidnight.diff(halfPastMidnight)).toBe(-40 * 60)
  expect(ServiceTime.on('2026-10-10', 10800).diff(ServiceTime.on('2026-10-09', 10800))).toBe(86400)
})

test('plus moves it by seconds, across 06:00 too', () => {
  const nine = ServiceTime.on('2026-10-07', 10800)

  expect(nine.plus(600)).toEqual(ServiceTime.on('2026-10-07', 11400))
  expect(nine.plus(-180)).toEqual(ServiceTime.on('2026-10-07', 10620))
  expect(ServiceTime.on('2026-10-07', 86100).plus(600)).toMatchObject({ day: '2026-10-08', seconds: 300 })
})

test('hhmm writes it as people read it', () => {
  expect(ServiceTime.on('2026-10-09', 10800).hhmm).toBe('09:00')
  expect(ServiceTime.on('2026-10-09', 64200).hhmm).toBe('23:50')
  expect(ServiceTime.on('2026-10-09', 66600).hhmm).toBe('00:30')
  expect(at('2026-10-09T09:00:59+03:00').hhmm).toBe('09:00')
})

test('secondsOf reads an HH:MM as files write it, and nothing else', () => {
  expect(ServiceTime.secondsOf('06:00')).toBe(0)
  expect(ServiceTime.secondsOf('09:00')).toBe(10800)
  expect(ServiceTime.secondsOf('23:50')).toBe(64200)
  expect(ServiceTime.secondsOf('00:30')).toBe(66600)
  expect(ServiceTime.secondsOf('05:59')).toBe(86340)

  for (const text of ['9:00', '24:00', '12:60', '18.00', '0930', '']) {
    expect(ServiceTime.secondsOf(text)).toBeNull()
  }
})
