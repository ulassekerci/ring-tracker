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
  expect(ServiceTime.fromLuxon(newYork)).toMatchObject({ day: '2026-10-10', minutes: 30 })
})

test('minutes are counted from 06:00, so 00:30 comes after 23:50', () => {
  const [nine, tenToMidnight, halfPastMidnight] = [
    at('2026-10-09T09:00:00+03:00'),
    at('2026-10-09T23:50:00+03:00'),
    at('2026-10-10T00:30:00+03:00'),
  ]

  expect(at('2026-10-09T06:00:00+03:00').minutes).toBe(0)
  expect(nine.minutes).toBe(180)
  expect(tenToMidnight.minutes).toBe(1070)
  expect(halfPastMidnight.minutes).toBe(1110)
  expect(at('2026-10-09T09:00:30+03:00').minutes).toBe(180.5)
  expect(nine < tenToMidnight && tenToMidnight < halfPastMidnight).toBe(true)
})

test('now is the present moment', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-10T00:30:00+03:00'))

  expect(ServiceTime.now()).toEqual(ServiceTime.on('2026-10-09', 1110))
})

test('on places minutes on a service day, and the moment can be had back', () => {
  const time = ServiceTime.on('2026-10-09', 1110)

  expect(time).toMatchObject({ day: '2026-10-09', minutes: 1110 })
  expect(time.toDate()).toEqual(new Date('2026-10-10T00:30:00+03:00'))
  expect(time.toLuxon().toISO()).toBe('2026-10-10T00:30:00.000+03:00')
  expect(ServiceTime.fromDate(time.toDate())).toEqual(time)
})

test('minutes outside the day land on the service day they belong to', () => {
  expect(ServiceTime.on('2026-10-09', 1445)).toMatchObject({ day: '2026-10-10', minutes: 5 })
  expect(ServiceTime.on('2026-10-09', -3)).toMatchObject({ day: '2026-10-08', minutes: 1437 })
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

test('diff is the minutes from another service time to this one', () => {
  const tenToMidnight = ServiceTime.on('2026-10-09', 1070)
  const halfPastMidnight = ServiceTime.on('2026-10-09', 1110)

  expect(halfPastMidnight.diff(tenToMidnight)).toBe(40)
  expect(tenToMidnight.diff(halfPastMidnight)).toBe(-40)
  expect(ServiceTime.on('2026-10-10', 180).diff(ServiceTime.on('2026-10-09', 180))).toBe(1440)
})

test('plus moves it by minutes, across 06:00 too', () => {
  const nine = ServiceTime.on('2026-10-07', 180)

  expect(nine.plus(10)).toEqual(ServiceTime.on('2026-10-07', 190))
  expect(nine.plus(-3)).toEqual(ServiceTime.on('2026-10-07', 177))
  expect(ServiceTime.on('2026-10-07', 1435).plus(10)).toMatchObject({ day: '2026-10-08', minutes: 5 })
})

test('hhmm writes it as people read it', () => {
  expect(ServiceTime.on('2026-10-09', 180).hhmm).toBe('09:00')
  expect(ServiceTime.on('2026-10-09', 1070).hhmm).toBe('23:50')
  expect(ServiceTime.on('2026-10-09', 1110).hhmm).toBe('00:30')
  expect(at('2026-10-09T09:00:59+03:00').hhmm).toBe('09:00')
})

test('minutesOf reads an HH:MM as files write it, and nothing else', () => {
  expect(ServiceTime.minutesOf('06:00')).toBe(0)
  expect(ServiceTime.minutesOf('09:00')).toBe(180)
  expect(ServiceTime.minutesOf('23:50')).toBe(1070)
  expect(ServiceTime.minutesOf('00:30')).toBe(1110)
  expect(ServiceTime.minutesOf('05:59')).toBe(1439)

  for (const text of ['9:00', '24:00', '12:60', '18.00', '0930', '']) {
    expect(ServiceTime.minutesOf(text)).toBeNull()
  }
})
