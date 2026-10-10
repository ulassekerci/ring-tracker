import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { everyDayAt } from './daily-timer.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** A time on campus, from its `YYYY-MM-DD HH:MM:SS`. */
const at = (clock: string) => new Date(`${clock.replace(' ', 'T')}+03:00`)

const seconds = 1000
const minutes = 60 * seconds
const hours = 60 * minutes

/** A timer for 06:05 made at this time, and how many times it has fired. */
function timerMadeAt(clock: string) {
  vi.setSystemTime(at(clock))
  const fired = { times: 0 }
  everyDayAt({ hour: 6, minute: 5 }, () => fired.times++)
  return fired
}

test('it fires at its time on campus, each day', () => {
  const fired = timerMadeAt('2026-03-10 05:00:00')

  vi.advanceTimersByTime(1 * hours + 4 * minutes + 59 * seconds)
  expect(fired.times).toBe(0)

  vi.advanceTimersByTime(1 * seconds)
  expect(fired.times).toBe(1)

  vi.advanceTimersByTime(24 * hours - 1 * seconds)
  expect(fired.times).toBe(1)

  vi.advanceTimersByTime(1 * seconds)
  expect(fired.times).toBe(2)
})

test('made just after its time, as by a backend that was restarting then, it skips that day', () => {
  const fired = timerMadeAt('2026-03-10 06:05:01')

  vi.advanceTimersByTime(24 * hours - 2 * seconds)
  expect(fired.times).toBe(0)

  vi.advanceTimersByTime(1 * seconds)
  expect(fired.times).toBe(1)
})

test('it fires at its time only: a machine that slept through it skips that day', () => {
  const fired = timerMadeAt('2026-03-10 05:00:00')

  // The clock moves on with the timers standing still, as on a machine that sleeps.
  vi.setSystemTime(at('2026-03-10 08:00:00'))
  vi.advanceTimersByTime(22 * hours)
  expect(fired.times).toBe(0)

  // 06:05 on the 11th.
  vi.advanceTimersByTime(5 * minutes)
  expect(fired.times).toBe(1)
})

test('a timer that goes off early waits for its time', () => {
  const fired = timerMadeAt('2026-03-10 05:00:00')

  // The clock falls behind the timers by a second.
  vi.setSystemTime(at('2026-03-10 04:59:59'))
  vi.advanceTimersByTime(1 * hours + 5 * minutes)
  expect(fired.times).toBe(0)

  vi.advanceTimersByTime(1 * seconds)
  expect(fired.times).toBe(1)
})
