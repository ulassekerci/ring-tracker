import { DateTime } from 'luxon'
import { afterEach, expect, test, vi } from 'vitest'
import { isServiceDay, isWeekend, serviceDayOf, ServiceTime } from './service-time.ts'

const luxon = (iso: string) => DateTime.fromISO(iso)
const at = (iso: string) => ServiceTime.fromLuxon(luxon(iso))

afterEach(() => {
  vi.useRealTimers()
})

test('a service day runs from 06:00 to 06:00 Europe/Istanbul, named after the date it starts on', () => {
  expect(serviceDayOf(luxon('2026-10-09T06:00:00+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(luxon('2026-10-09T23:59:59+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(luxon('2026-10-10T00:30:00+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(luxon('2026-10-10T05:59:59.999+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(luxon('2026-10-10T06:00:00+03:00'))).toBe('2026-10-10')
})

test('the night after the last day of a year belongs to that year', () => {
  expect(serviceDayOf(luxon('2027-01-01T00:30:00+03:00'))).toBe('2026-12-31')
})

test("06:00 is Istanbul's, whatever zone the time was written in", () => {
  expect(serviceDayOf(luxon('2026-10-09T02:59:59Z'))).toBe('2026-10-08')
  expect(serviceDayOf(luxon('2026-10-09T03:00:00Z'))).toBe('2026-10-09')
  expect(at('2026-10-09T02:59:59Z').seconds).toBe(86399)
  expect(at('2026-10-09T03:00:00Z').seconds).toBe(0)

  // 23:30 on the 9th in New York is 06:30 on the 10th in Istanbul.
  const newYork = DateTime.fromISO('2026-10-09T23:30:00', { zone: 'America/New_York' })
  expect(serviceDayOf(newYork)).toBe('2026-10-10')
  expect(ServiceTime.fromLuxon(newYork).seconds).toBe(1800)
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

test("it doesn't know its day: 09:00 is the same service time on every service day", () => {
  expect(at('2026-10-09T09:00:00+03:00')).toEqual(at('2026-10-12T09:00:00+03:00'))
  expect(at('2026-10-09T09:00:00+03:00')).toEqual(new ServiceTime(10800))
})

test('it counts whole seconds, and drops what is under one', () => {
  expect(at('2026-10-09T09:00:07.345+03:00')).toEqual(new ServiceTime(10807))
  expect(at('2026-10-09T09:00:07.999+03:00').seconds).toBe(10807)
  expect(new ServiceTime(10807.9).seconds).toBe(10807)
  expect(new ServiceTime(10800).plus({ seconds: 7.9 }).seconds).toBe(10807)
  expect(new ServiceTime(10807).toLuxon('2026-10-09').toISO()).toBe('2026-10-09T09:00:07.000+03:00')
})

test('a DateTime comes back from its service time at the start of its second', () => {
  const nine = luxon('2026-10-09T09:00:00+03:00').toMillis()
  // 2,000 times 4,177 ms apart: over two hours, with every millisecond ending among them.
  const changed = Array.from({ length: 2000 }, (_, i) => nine + i * 4177).filter((ms) => {
    const time = DateTime.fromMillis(ms)
    return ServiceTime.fromLuxon(time).toLuxon(serviceDayOf(time)).toMillis() !== ms - (ms % 1000)
  })

  expect(changed).toEqual([])
})

test('now is the present time', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-10T00:30:00+03:00'))

  expect(ServiceTime.now()).toEqual(new ServiceTime(66600))
})

test("toLuxon places it on a service day: Friday's 00:30 is Saturday 00:30 on the calendar", () => {
  const halfPastMidnight = new ServiceTime(66600).toLuxon('2026-10-09')

  expect(halfPastMidnight.toISO()).toBe('2026-10-10T00:30:00.000+03:00')
  expect(serviceDayOf(halfPastMidnight)).toBe('2026-10-09')
  expect(ServiceTime.fromLuxon(halfPastMidnight)).toEqual(new ServiceTime(66600))
  expect(new ServiceTime(10800).toLuxon('2026-10-09').toISO()).toBe('2026-10-09T09:00:00.000+03:00')
})

test("a day that isn't a real YYYY-MM-DD is refused", () => {
  expect(isServiceDay('2026-10-07')).toBe(true)
  expect(isServiceDay('2026-10-7')).toBe(false)
  expect(isServiceDay('2026-02-30')).toBe(false)
  expect(() => new ServiceTime(0).toLuxon('2026-10-7')).toThrow('"2026-10-7" is not a service day')
  expect(() => new ServiceTime(0).toLuxon('2026-02-30')).toThrow('"2026-02-30" is not a service day')
  expect(() => isWeekend('2026-10-7')).toThrow('"2026-10-7" is not a service day')
})

test('a service day is a weekend day by the date it starts on', () => {
  // Friday night, though Saturday on the calendar.
  expect(isWeekend(serviceDayOf(luxon('2026-10-10T00:30:00+03:00')))).toBe(false)
  expect(isWeekend(serviceDayOf(luxon('2026-10-10T06:00:00+03:00')))).toBe(true)
  // Sunday night, though Monday on the calendar.
  expect(isWeekend(serviceDayOf(luxon('2026-10-12T01:00:00+03:00')))).toBe(true)
  expect(isWeekend(serviceDayOf(luxon('2026-10-12T06:00:00+03:00')))).toBe(false)
})

test('diff is how far one service time is after another, negative when it is the earlier', () => {
  const tenToMidnight = new ServiceTime(64200)
  const halfPastMidnight = new ServiceTime(66600)

  expect(halfPastMidnight.diff(tenToMidnight).as('minutes')).toBe(40)
  expect(tenToMidnight.diff(halfPastMidnight).as('minutes')).toBe(-40)
})

test('plus and minus move it by hours, minutes and seconds', () => {
  const nine = new ServiceTime(10800)

  expect(nine.plus({ minutes: 10 })).toEqual(new ServiceTime(11400))
  expect(nine.minus({ minutes: 3 })).toEqual(new ServiceTime(10620))
  expect(nine.plus({ hours: 1, minutes: 30, seconds: 15 })).toEqual(new ServiceTime(16215))
  expect(nine.minus({ hours: 1, minutes: 30, seconds: 15 })).toEqual(new ServiceTime(5385))
})

test('past either end of the day it is still counted from the same 06:00', () => {
  const before = new ServiceTime(60).minus({ minutes: 3 })
  const after = new ServiceTime(86100).plus({ minutes: 10 })

  expect(before.seconds).toBe(-120)
  expect(after.seconds).toBe(86700)
  expect(before < new ServiceTime(60) && new ServiceTime(86100) < after).toBe(true)
  expect([before.toHuman(), after.toHuman()]).toEqual(['05:58', '06:05'])
  expect(before.toLuxon('2026-10-09').toISO()).toBe('2026-10-09T05:58:00.000+03:00')
  expect(after.toLuxon('2026-10-09').toISO()).toBe('2026-10-10T06:05:00.000+03:00')
})

test('toHuman writes it as people read it', () => {
  expect(new ServiceTime(10800).toHuman()).toBe('09:00')
  expect(new ServiceTime(64200).toHuman()).toBe('23:50')
  expect(new ServiceTime(66600).toHuman()).toBe('00:30')
  expect(at('2026-10-09T09:00:59+03:00').toHuman()).toBe('09:00')
})

test('fromFormat reads an HH:mm as files write it, and nothing else', () => {
  const seconds = (text: string) => ServiceTime.fromFormat(text, 'HH:mm')?.seconds

  expect(seconds('06:00')).toBe(0)
  expect(seconds('09:00')).toBe(10800)
  expect(seconds('23:50')).toBe(64200)
  expect(seconds('00:30')).toBe(66600)
  expect(seconds('05:59')).toBe(86340)

  for (const text of ['9:00', '24:00', '12:60', '18.00', '0930', '']) {
    expect(ServiceTime.fromFormat(text, 'HH:mm')).toBeNull()
  }
})

test('JSON carries it as its seconds', () => {
  expect(JSON.stringify({ time: new ServiceTime(66600) })).toBe('{"time":66600}')
})
