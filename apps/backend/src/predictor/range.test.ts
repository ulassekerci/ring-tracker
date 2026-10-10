import { expect, test } from 'vitest'
import { ServiceTime } from '../data/load.ts'
import { profileOf } from './profile.ts'
import type { PastPassage, PastTrip } from './profile.ts'
import { horizonOf, rangeOf } from './range.ts'

/** A made-up line of four stops, 1 km apart along its path. */
const line = { id: 'made-up', places: [0, 1000, 2000, 3000] }

/** The service day the departures of these tests are on: a Tuesday in semester. */
const tuesday = { date: '2026-03-10', inSemester: true }

const nineOClock = ServiceTime.fromFormat('09:00', 'HH:mm')!

/**
 * Past tracked trips of the made-up line at 09:00, in semester, one on each service day up to the Monday
 * before. Each is how many minutes after its departure time it departed the first stop and reached each stop
 * after it. A null is a stop it has no time at.
 */
const past = (trips: (number | null)[][]): PastTrip[] =>
  trips.map((minutes, i) => ({
    line: line.id,
    serviceDay: `2026-02-${String(1 + i).padStart(2, '0')}`,
    inSemester: true,
    time: nineOClock,
    plate: '06 BK 1001',
    passages: minutes.flatMap((after, position): PastPassage[] => {
      if (after === null) return []
      return position === 0 ? [{ position, departed: after * 60 }] : [{ position, reached: after * 60 }]
    }),
  }))

/** The profile of the Tuesday's 09:00 of the made-up line, from these past trips. */
const profileFrom = (trips: PastTrip[]) => profileOf(trips, tuesday, { line, time: nineOClock })!

test('a ghost bus’s range at a stop is built outward from its estimate, from the spread of the past trips’ time from the departure time to the stop', () => {
  // Eleven trips, so their p10, p50 and p90 are the 2nd, the 6th and the 10th in their order. They reach the
  // second stop 3, 5 and 8 min after the departure time.
  const toSecondStop = [5, 2, 4, 9, 3, 5, 4, 8, 5, 6, 4]
  const profile = profileFrom(past(toSecondStop.map((minutes) => [0, minutes, 20, 30])))

  const spread = profile.spreads()[1]!
  expect(spread).toEqual({ low: 2 * 60, high: 3 * 60 })
  // The estimate is 5 min after the departure time. Its range starts 1.5 × 2 min before it and ends 0.5 × 3
  // min after it.
  const range = rangeOf({ estimate: profile.toStop(1), spread, factors: { low: 1.5, high: 0.5 }, now: 0 })
  expect(range).toEqual({ from: 2 * 60, to: 6.5 * 60 })
})

test('a tracked bus’s range is built from the spread of the past trips’ time from its latest known stop passage to the stop, stretched by its pace', () => {
  // The same eleven times, now from the first stop to the second: each trip departed the first stop some
  // minutes late. A twelfth has no time at the first stop, so it says nothing of the time from there.
  const fromFirstToSecond = [5, 2, 4, 9, 3, 5, 4, 8, 5, 6, 4]
  const late = [0, 6, 1, 0, 5, 2, 3, 0, 4, 1, 2]
  const profile = profileFrom(
    past([...fromFirstToSecond.map((minutes, i) => [late[i]!, late[i]! + minutes, 30, 40]), [null, 25, 30, 40]]),
  )

  // The trip departed the first stop 1 min after its departure time, and that is its latest stop passage half
  // a minute later. The time from there to the second stop is read trip by trip: it isn't how far the times
  // to the second stop are spread, less how far the times to the first are.
  const spread = profile.spreadsFrom([{ position: 0, departed: 60 }], 90)[1]!
  expect(spread).toEqual({ low: 2 * 60, high: 3 * 60 })
  expect(profile.spreads()[1]).not.toEqual(spread)
  // At a pace of 1.2 its range starts 1.2 × 1.5 × 2 min before the estimate and ends 1.2 × 0.5 × 3 min after it.
  const range = rangeOf({ estimate: 600, spread, factors: { low: 1.5, high: 0.5 }, pace: 1.2, now: 90 })
  expect(range).toEqual({ from: 600 - 216, to: 600 + 108 })
})

test('a stop has no spread, and so no range, where under 5 past trips have the times it is read from', () => {
  // Four trips have a time at the second stop, and all five at the third.
  const profile = profileFrom(
    past([
      [0, 5, 20, 30],
      [0, 6, 20, 30],
      [0, 4, 22, 30],
      [0, 7, 25, 30],
      [null, null, 25, 30],
    ]),
  )

  expect(profile.spreads()[1]).toBeUndefined()
  // Its estimate is still the median of the four.
  expect(profile.toStop(1)).toBe(5.5 * 60)
  expect(profile.spreads()[2]).toEqual({ low: 2 * 60, high: 3 * 60 })
  // Counted from the first stop, the third has four trips with both times.
  expect(profile.spreadsFrom([{ position: 0, departed: 60 }], 90)[2]).toBeUndefined()
})

test('a range never starts before the time its estimate is made at, and never ends before the estimate', () => {
  const spread = { low: 2 * 60, high: 3 * 60 }

  // The estimate is 1 min ahead of 09:10, and its low side is 2 min wide.
  expect(rangeOf({ estimate: 660, spread, factors: { low: 1, high: 1 }, now: 600 })).toEqual({ from: 600, to: 840 })
  // A factor under 0 would end it 1.5 min before the estimate.
  expect(rangeOf({ estimate: 660, spread, factors: { low: 1, high: -0.5 }, now: 0 })).toEqual({ from: 540, to: 660 })
})

test('an estimate is beyond the first horizon when it puts the stop more than 10 min ahead', () => {
  expect(horizonOf(10 * 60)).toBe('upTo10Min')
  expect(horizonOf(10 * 60 + 1)).toBe('beyond')
})
