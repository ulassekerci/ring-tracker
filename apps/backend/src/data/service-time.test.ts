import { expect, test } from 'vitest'
import { serviceDayOf } from './service-time.ts'

test('a service day runs from 06:00 to 06:00 Europe/Istanbul, named after the date it starts on', () => {
  expect(serviceDayOf(new Date('2026-10-09T06:00:00+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(new Date('2026-10-09T23:59:59+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(new Date('2026-10-10T00:30:00+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(new Date('2026-10-10T05:59:59.999+03:00'))).toBe('2026-10-09')
  expect(serviceDayOf(new Date('2026-10-10T06:00:00+03:00'))).toBe('2026-10-10')
})

test('the night after the last day of a year belongs to that year', () => {
  expect(serviceDayOf(new Date('2027-01-01T00:30:00+03:00'))).toBe('2026-12-31')
})

test("06:00 is Istanbul's, whatever zone the moment was written in", () => {
  expect(serviceDayOf(new Date('2026-10-09T02:59:59Z'))).toBe('2026-10-08')
  expect(serviceDayOf(new Date('2026-10-09T03:00:00Z'))).toBe('2026-10-09')
})
