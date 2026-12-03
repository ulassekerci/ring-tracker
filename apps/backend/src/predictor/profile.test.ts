import { DateTime } from 'luxon'
import { expect, test } from 'vitest'
import { ServiceTime } from '../data/load.ts'
import { profileOf } from './profile.ts'
import type { PastPassage, PastTrip } from './profile.ts'

/** A made-up line of four stops, 1 km apart along its path. */
const line = { id: 'made-up', places: [0, 1000, 2000, 3000] }

/** The service day the departures of these tests are on: a Tuesday in semester. */
const tuesday = { date: '2026-03-10', inSemester: true }

const clock = (text: string) => ServiceTime.fromFormat(text, 'HH:mm')!

/** The departure of the made-up line these tests ask a profile for, at this HH:MM. */
const departure = (time = '09:00') => ({ line, time: clock(time) })

/**
 * A past tracked trip of the made-up line, in semester: its service day, its departure time as HH:MM, and how
 * many minutes after that it departed the first stop and reached each stop after it. A null is a stop it has no
 * time at.
 */
const past = (
  serviceDay: string,
  time = '09:00',
  minutes: (number | null)[] = [1, 4, 7, 10],
  other: Partial<PastTrip> = {},
): PastTrip => ({
  line: line.id,
  serviceDay,
  inSemester: true,
  time: clock(time),
  plate: '06 BK 1001',
  passages: minutes.flatMap((after, position): PastPassage[] => {
    if (after === null) return []
    return position === 0 ? [{ position, departed: after * 60 }] : [{ position, reached: after * 60 }]
  }),
  ...other,
})

/** Past trips of the made-up line on service days of March 2026, one on each of these days of the month. */
const inMarch = (days: number[], time = '09:00', minutes?: (number | null)[]) =>
  days.map((day) => past(`2026-03-${String(day).padStart(2, '0')}`, time, minutes))

/** The service days of a profile's past trips, in their order. */
const daysOf = (profile: ReturnType<typeof profileOf>) => profile!.trips.map((trip) => trip.serviceDay).sort()

/** A profile's median time to each stop of the made-up line, in minutes after the departure time. */
const minutesToStops = (profile: ReturnType<typeof profileOf>) =>
  line.places.map((_, position) => profile!.toStop(position) / 60)

test('a profile is how long after the departure time the past trips got to each stop, and its median is the estimate', () => {
  const profile = profileOf(
    [
      past('2026-03-03', '09:00', [1, 4, 7, 10]),
      past('2026-03-04', '09:00', [2, 6, 9, 14]),
      past('2026-03-05', '09:00', [0, 5, 11, 12]),
    ],
    tuesday,
    departure('09:00'),
  )

  expect(profile!.trips).toHaveLength(3)
  expect(minutesToStops(profile)).toEqual([1, 5, 9, 12])
})

test('only past trips of the departure’s own line count', () => {
  const profile = profileOf(
    [
      past('2026-03-03'),
      past('2026-03-04', '09:00', [20, 40, 60, 80], { line: 'another' }),
      past('2026-03-05', '09:00', [20, 40, 60, 80], { line: 'another' }),
    ],
    tuesday,
    departure('09:00'),
  )

  expect(profile!.trips.map((trip) => trip.serviceDay)).toEqual(['2026-03-03'])
  expect(minutesToStops(profile)).toEqual([1, 4, 7, 10])
})

test('in semester and out of semester are learned apart', () => {
  const history = [
    past('2026-02-10', '09:00', [0, 2, 4, 6], { inSemester: false }),
    past('2026-02-11', '09:00', [0, 2, 4, 6], { inSemester: false }),
    past('2026-03-03', '09:00', [1, 4, 7, 10]),
  ]

  const inSemester = profileOf(history, tuesday, departure('09:00'))
  expect(inSemester!.trips.map((trip) => trip.serviceDay)).toEqual(['2026-03-03'])
  expect(minutesToStops(inSemester)).toEqual([1, 4, 7, 10])

  const outOfSemester = profileOf(history, { date: '2026-07-14', inSemester: false }, departure('09:00'))
  expect(outOfSemester!.trips.map((trip) => trip.serviceDay)).toEqual(['2026-02-10', '2026-02-11'])
  expect(minutesToStops(outOfSemester)).toEqual([0, 2, 4, 6])
})

test('with no past trips in its semester status, a departure has no profile', () => {
  const inSemesterOnly = [past('2026-03-03'), past('2026-03-04'), past('2026-03-05')]

  expect(
    profileOf(inSemesterOnly, { date: '2026-07-14', inSemester: false }, departure('09:00')),
  ).toBeUndefined()
  expect(profileOf([], tuesday, departure('09:00'))).toBeUndefined()
})

test('a trip of the departure’s own service day or of a later one doesn’t count', () => {
  const profile = profileOf(
    [
      past('2026-03-09'),
      past('2026-03-10', '08:40', [20, 40, 60, 80]),
      past('2026-03-11', '09:00', [20, 40, 60, 80]),
    ],
    tuesday,
    departure('09:00'),
  )

  expect(profile!.trips.map((trip) => trip.serviceDay)).toEqual(['2026-03-09'])
})

test('the trips of the last 182 days count, where there are 8 of them', () => {
  // The Tuesday is 2026-03-10, and 182 days before it is 2025-09-09.
  const lately = inMarch([2, 3, 4, 5, 6, 7, 8])
  const profile = profileOf(
    [past('2025-09-08', '09:00', [20, 40, 60, 80]), past('2025-09-09'), ...lately],
    tuesday,
    departure('09:00'),
  )

  expect(daysOf(profile)).toEqual(['2025-09-09', ...lately.map((trip) => trip.serviceDay)])
})

test('with fewer than 8 trips in the last 182 days, all of the line’s history in that semester status counts', () => {
  const lately = inMarch([2, 3, 4, 5, 6, 7])
  const history = [
    past('2025-03-12'),
    past('2025-09-08'),
    past('2025-09-09'),
    past('2025-07-15', '09:00', [20, 40, 60, 80], { inSemester: false }),
    ...lately,
  ]

  expect(daysOf(profileOf(history, tuesday, departure('09:00')))).toEqual([
    '2025-03-12',
    '2025-09-08',
    '2025-09-09',
    ...lately.map((trip) => trip.serviceDay),
  ])
})

test('the last 182 days’ 8 trips are counted whatever their service time, and the stretch widens among them alone', () => {
  // None of March's eight departed within 30 min of 09:00. An older trip departed at 09:00 itself.
  const lately = ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30'].map((time, i) =>
    past(`2026-03-0${1 + i}`, time),
  )
  const profile = profileOf([past('2025-09-08', '09:00'), ...lately], tuesday, departure('09:00'))

  expect(daysOf(profile)).toEqual(lately.map((trip) => trip.serviceDay))
})

/** The departure times of a profile's past trips as HH:MM, in their order. */
const timesOf = (profile: ReturnType<typeof profileOf>) =>
  profile!.trips.map((trip) => trip.time.toHuman()).sort()

test('of those, the trips whose departure time is within 30 min of this one’s count', () => {
  const within = ['08:30', '08:40', '08:50', '09:00', '09:00', '09:10', '09:20', '09:30']
  const history = [...within, '08:29', '09:31', '12:00'].map((time, i) =>
    past(`2026-03-0${1 + (i % 9)}`, time),
  )

  expect(timesOf(profileOf(history, tuesday, departure('09:00')))).toEqual(within)
})

test('with fewer than 8 within 30 min, the 8 trips nearest in service time count, and those tied with the 8th', () => {
  // Three are within 30 min of 09:00. The 8th nearest is 2 h from it, and so is the 9th.
  const nearest = ['07:00', '07:30', '08:00', '08:55', '09:00', '09:10', '10:00', '10:30', '11:00']
  const history = [...nearest, '06:59', '12:00', '00:30'].map((time, i) =>
    past(`2026-03-0${1 + (i % 9)}`, time),
  )

  expect(timesOf(profileOf(history, tuesday, departure('09:00')))).toEqual(nearest)
})

test('a line and semester status with 8 past trips or fewer gives every departure all of them', () => {
  const history = ['07:00', '07:30', '09:00', '13:00', '18:00'].map((time, i) =>
    past(`2026-03-0${1 + i}`, time),
  )

  expect(timesOf(profileOf(history, tuesday, departure('23:30')))).toEqual([
    '07:00',
    '07:30',
    '09:00',
    '13:00',
    '18:00',
  ])
})

test('between stops a profile is read along the line’s path, from 40 m after a stop to 40 m before the next', () => {
  // A stop of the made-up line is reached 40 m before its place and departed 40 m after it.
  const trip = past('2026-03-09', '09:00', [], {
    passages: [
      { position: 0, departed: 60 },
      { position: 1, reached: 240, departed: 300 },
      { position: 2, reached: 480, departed: 540 },
      { position: 3, reached: 720 },
    ],
  })
  const profile = profileOf([trip], tuesday, departure('09:00'))!

  expect([40, 500, 960, 1000, 1040, 1500, 2960].map((s) => profile.at(s))).toEqual([
    60, 150, 240, 270, 300, 390, 720,
  ])
  // Before the first stop is departed it is the first stop's time, and past the last stop the last's.
  expect([0, 3000].map((s) => profile.at(s))).toEqual([60, 720])
})

test('a stop no past trip has a time at gets its time from the stops around it, read along the path', () => {
  // Nothing times the third stop, 2 km along. The second is reached 960 m along, and the last 2,960 m along.
  const profile = profileOf(
    [past('2026-03-06', '09:00', [1, 4, null, 10]), past('2026-03-09', '09:00', [1, 4, null, 10])],
    tuesday,
    departure('09:00'),
  )

  expect(minutesToStops(profile)).toEqual([1, 4, 7, 10])
})

test('a stop’s time is never before the time of the stop before it', () => {
  // The second stop is timed by one trip and the third by another, which got there sooner.
  const profile = profileOf(
    [past('2026-03-06', '09:00', [1, 10, null, null]), past('2026-03-09', '09:00', [1, null, 8, 12])],
    tuesday,
    departure('09:00'),
  )

  expect(minutesToStops(profile)).toEqual([1, 10, 10, 12])
})

test('past trips with no time at a stop the line has give no profile', () => {
  // The made-up line has four stops, and this trip was derived when it had more.
  const derivedBefore = past('2026-03-09', '09:00', [], { passages: [{ position: 7, reached: 600 }] })

  expect(profileOf([derivedBefore], tuesday, departure('09:00'))).toBeUndefined()
})

test('a departure no vehicle has started is estimated at each stop as its departure time plus the median time to the stop', () => {
  const profile = profileOf(
    [
      past('2026-03-05', '09:00', [1, 4, 7, 10]),
      past('2026-03-06', '09:00', [2, 6, 9, 14]),
      past('2026-03-09', '09:00', [0, 5, 11, 12]),
    ],
    tuesday,
    departure('09:00'),
  )!

  const estimates = profile.estimates(DateTime.fromISO('2026-03-10T09:00:00+03:00'))

  expect(estimates.map((time) => time.setZone('Europe/Istanbul').toFormat('HH:mm:ss'))).toEqual([
    '09:01:00',
    '09:05:00',
    '09:09:00',
    '09:12:00',
  ])
})

test('a tracked trip is estimated from its latest fix: the fix’s time, and the median time from there to each stop times the pace', () => {
  // The median reaches the second stop's mark, 960 m along, 5 min after the departure time, and the third's
  // and the last's 10 and 15 min after it.
  const profile = profileOf([past('2026-03-09', '09:00', [0, 5, 10, 15])], tuesday, departure('09:00'))!
  const minutes = (estimates: number[]) => estimates.map((after) => after / 60)

  // A fix at the second stop's mark, 6 min after the departure time: the stops ahead are 5 and 10 min ahead.
  const atTheMark = { after: 6 * 60, s: 960 }
  expect(minutes(profile.estimatesFrom(atTheMark, 1)).slice(2)).toEqual([11, 16])
  // At a pace of 1.1 a stop the profile puts 5 min ahead is 5.5 min ahead.
  expect(minutes(profile.estimatesFrom(atTheMark, 1.1)).slice(2)).toEqual([expect.closeTo(11.5), expect.closeTo(17)])

  // A fix half way between two marks is read half way between their times, 7.5 min. A stop the trip is past
  // is estimated at the fix's time, never before it.
  expect(minutes(profile.estimatesFrom({ after: 8 * 60, s: 1460 }, 1))).toEqual([8, 8, 10.5, 15.5])
})

test('a departure no vehicle has started is likely to depart each stop but the first and last at its departure time plus the median time to where the stop is departed', () => {
  const timed = (reached: number, departed: number) => ({ reached: reached * 60, departed: departed * 60 })
  const trip = (serviceDay: string, second: [number, number], third: [number, number]) =>
    past(serviceDay, '09:00', [], {
      passages: [
        { position: 0, departed: 60 },
        { position: 1, ...timed(...second) },
        { position: 2, ...timed(...third) },
        { position: 3, reached: 12 * 60 },
      ],
    })
  const profile = profileOf(
    [
      trip('2026-03-05', [4, 4.5], [7, 8]),
      trip('2026-03-06', [5, 6], [9, 9.5]),
      trip('2026-03-09', [5, 5], [8, 10]),
    ],
    tuesday,
    departure('09:00'),
  )!

  const departed = profile.departedEstimates(DateTime.fromISO('2026-03-10T09:00:00+03:00'))

  expect(departed.map((time) => time.setZone('Europe/Istanbul').toFormat('HH:mm:ss'))).toEqual([
    '09:05:00',
    '09:09:30',
  ])
})

test('a tracked trip departs each stop but the first and last at the fix’s time and the median time from there to where the stop is departed times the pace', () => {
  // The median departs the second stop's mark, 1,040 m along, 6 min after the departure time, and the third's,
  // 2,040 m along, 12 min after it.
  const trip = past('2026-03-09', '09:00', [], {
    passages: [
      { position: 0, departed: 0 },
      { position: 1, reached: 5 * 60, departed: 6 * 60 },
      { position: 2, reached: 10 * 60, departed: 12 * 60 },
      { position: 3, reached: 15 * 60 },
    ],
  })
  const profile = profileOf([trip], tuesday, departure('09:00'))!
  const minutes = (estimates: number[]) => estimates.map((after) => after / 60)

  // A fix where the second stop is reached, 7 min after the departure time: it departs that stop 1 min on, and
  // the third 7 min on.
  expect(minutes(profile.departedFrom({ after: 7 * 60, s: 960 }, 1))).toEqual([8, 14])
  // At a pace of 1.5 it waits at a stop half as long again too.
  expect(minutes(profile.departedFrom({ after: 7 * 60, s: 960 }, 1.5))).toEqual([8.5, 17.5])
  // A fix half way between the second stop's departed mark and the third's reached one is read half way
  // between their times, 8 min. A stop the trip is past it departed at the fix's time.
  expect(minutes(profile.departedFrom({ after: 11 * 60, s: 1500 }, 1))).toEqual([11, 15])
})
