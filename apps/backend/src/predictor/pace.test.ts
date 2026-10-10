import { expect, test } from 'vitest'
import { ServiceTime } from '../data/load.ts'
import { Pace } from './pace.ts'
import { profileOf } from './profile.ts'
import type { PastPassage, PastTrip } from './profile.ts'

/**
 * Three made-up lines of four stops, 1 km apart along their paths. `usually` is how many minutes after its
 * departure time a trip departs the first stop and reaches each stop after it.
 */
const lines = [
  { id: 'made-up', places: [0, 1000, 2000, 3000], usually: [0, 10, 20, 30] },
  { id: 'another', places: [0, 1000, 2000, 3000], usually: [0, 10, 20, 30] },
  { id: 'uneven', places: [0, 1000, 2000, 3000], usually: [0, 5, 9, 13] },
]

const clock = (text: string) => ServiceTime.fromFormat(text, 'HH:mm')!

/**
 * A tracked trip of the made-up line, in semester, by the vehicle these tests ask the pace of: its service day,
 * its departure time as HH:MM, and how many minutes after that it departed the first stop and reached each
 * stop after it, as far as it got.
 */
const trip = (
  serviceDay: string,
  time: string,
  minutes: number[],
  other: Partial<PastTrip> = {},
): PastTrip => ({
  line: 'made-up',
  plate: '06 BK 1001',
  serviceDay,
  inSemester: true,
  time: clock(time),
  passages: minutes.map(
    (after, position): PastPassage =>
      position === 0 ? { position, departed: after * 60 } : { position, reached: after * 60 },
  ),
  ...other,
})

/**
 * What every profile of these tests learns from: nine trips of each line in February, by another vehicle, at
 * every hour from 06:00 to 14:00. Each drove as its line usually does, so that is the median.
 */
const usual = lines.flatMap((line) =>
  Array.from({ length: 9 }, (_, i) =>
    trip(`2026-02-0${1 + i}`, `${String(6 + i).padStart(2, '0')}:00`, line.usually, {
      line: line.id,
      plate: '06 BK 2002',
    }),
  ),
)

/**
 * The vehicle's pace on `trip`, this many minutes after its departure time. `others` are trips the pace may
 * read. Each trip is read against its own profile, which learns from the usual trips and from the others.
 */
function paceAt(trip: PastTrip, others: PastTrip[], minutes: number): number {
  const history = [...usual, ...others]
  const driven = (trip: PastTrip) => {
    const day = { date: trip.serviceDay, inSemester: trip.inSemester }
    const line = lines.find(({ id }) => id === trip.line)!
    return { trip, pairs: profileOf(history, day, { line, time: trip.time })?.pairs(trip) ?? [] }
  }
  return new Pace(driven(trip), others.map(driven)).at(minutes * 60)
}

test('a vehicle that took 12 min over a stretch its profile gives 10 min, with no earlier trips, has a pace of 1.1', () => {
  // It departed the first stop at its departure time and reached the second 12 min later.
  const soFar = trip('2026-03-10', '09:00', [0, 12])

  // (12 + 10 × 1) / (10 + 10).
  expect(paceAt(soFar, [], 12)).toBeCloseTo(1.1, 10)
})

test('a pair counts less the older it is: half as much 30 min after its later time, a quarter after 60', () => {
  const soFar = trip('2026-03-10', '09:00', [0, 12])

  // (½ × 12 + 10) / (½ × 10 + 10), then (¼ × 12 + 10) / (¼ × 10 + 10).
  expect(paceAt(soFar, [], 42)).toBeCloseTo(16 / 15, 10)
  expect(paceAt(soFar, [], 72)).toBeCloseTo(13 / 12.5, 10)
})

test('it reads the trip’s stop passages so far: a pair is read from its later time on', () => {
  // The whole trip, as the replay holds it: it reached the second stop 12 min after its departure time.
  const whole = trip('2026-03-10', '09:00', [0, 12, 22, 32])

  expect(paceAt(whole, [], 11)).toBe(1)
  expect(paceAt(whole, [], 12)).toBeCloseTo(1.1, 10)
})

test('how long a pair took is clipped to between a third of its profile time and three times it', () => {
  // 40 min over a stretch of 10 counts as 30: (30 + 10) / (10 + 10).
  expect(paceAt(trip('2026-03-10', '09:00', [0, 40]), [], 40)).toBeCloseTo(2, 10)
  // And 1 min as 3 min 20 s: (3⅓ + 10) / (10 + 10).
  expect(paceAt(trip('2026-03-10', '09:00', [0, 1]), [], 1)).toBeCloseTo(2 / 3, 10)
})

test('the pace applies once 5 min of profile time has been read, and is 1 until then', () => {
  // The uneven line's profile gives 5 min from its first stop to its second, and 4 min from there to its third.
  const uneven = (passages: PastPassage[]) => trip('2026-03-10', '09:00', [], { line: 'uneven', passages })

  // 6 min over the 4 min, with no time at the first stop: 4 min has been read.
  const overFour = uneven([
    { position: 1, reached: 6 * 60 },
    { position: 2, reached: 12 * 60 },
  ])
  expect(paceAt(overFour, [], 12)).toBe(1)
  // 6 min over the 5 min: (6 + 10) / (5 + 10).
  const overFive = uneven([
    { position: 0, departed: 0 },
    { position: 1, reached: 6 * 60 },
  ])
  expect(paceAt(overFive, [], 6)).toBeCloseTo(16 / 15, 10)
})

test('it reads the vehicle’s earlier trips that service day too, on any line, and no other vehicle’s', () => {
  // The 09:00 as it departs: nothing of it has been read.
  const soFar = trip('2026-03-10', '09:00', [0])
  // A trip of the other line that took 12 min over its first 10, up to 08:30, and one of this line up to 08:00.
  const onAnother = trip('2026-03-10', '08:18', [0, 12], { line: 'another' })
  const before = trip('2026-03-10', '07:48', [0, 12])

  // (½ × 12 + 10) / (½ × 10 + 10), then (½ × 12 + ¼ × 12 + 10) / (½ × 10 + ¼ × 10 + 10).
  expect(paceAt(soFar, [onAnother], 0)).toBeCloseTo(16 / 15, 10)
  expect(paceAt(soFar, [onAnother, before], 0)).toBeCloseTo(19 / 17.5, 10)

  // Another vehicle's trip, the vehicle's own later that day, and its own on the other line the day before.
  const anothers = { ...onAnother, plate: '06 BK 2002' }
  const later = trip('2026-03-10', '09:18', [0, 12], { line: 'another' })
  const dayBefore = { ...onAnother, serviceDay: '2026-03-09' }
  expect(paceAt(soFar, [anothers, later, dayBefore], 0)).toBe(1)
})

test('the pace is drawn towards its prior: the vehicle’s pace on this line over the 7 service days before', () => {
  // The day before, the vehicle's 09:00 took 12 min over each 10 of the profile: (36 + 30) / (30 + 30) is 1.1.
  const dayBefore = trip('2026-03-09', '09:00', [0, 12, 24, 36])

  // With nothing read today the pace is its prior.
  expect(paceAt(trip('2026-03-10', '09:00', [0]), [dayBefore], 0)).toBeCloseTo(1.1, 10)
  // With 12 min over 10 read today: (12 + 10 × 1.1) / (10 + 10).
  expect(paceAt(trip('2026-03-10', '09:00', [0, 12]), [dayBefore], 12)).toBeCloseTo(1.15, 10)
})

test('the prior reads the 7 service days before, this line and this vehicle alone', () => {
  const soFar = trip('2026-03-10', '09:00', [0])
  const slow = [0, 12, 24, 36]

  expect(paceAt(soFar, [trip('2026-03-03', '09:00', slow)], 0)).toBeCloseTo(1.1, 10)
  expect(paceAt(soFar, [trip('2026-03-02', '09:00', slow)], 0)).toBe(1)
  expect(paceAt(soFar, [trip('2026-03-11', '09:00', slow)], 0)).toBe(1)
  expect(paceAt(soFar, [trip('2026-03-09', '09:00', slow, { line: 'another' })], 0)).toBe(1)
  expect(paceAt(soFar, [trip('2026-03-09', '09:00', slow, { plate: '06 BK 2002' })], 0)).toBe(1)
})

test('the prior reads the pairs within 60 min of the departure’s service time, clipped and whatever their age', () => {
  const soFar = trip('2026-03-10', '09:00', [0])

  // The pairs of the day before's 07:30 end at 07:42, 07:54 and 08:06: the last alone is read, (12 + 30) / (10 + 30).
  expect(paceAt(soFar, [trip('2026-03-09', '07:30', [0, 12, 24, 36])], 0)).toBeCloseTo(1.05, 10)
  // One that ends at 10:00 is read, and one that ends a minute later isn't.
  expect(paceAt(soFar, [trip('2026-03-09', '09:48', [0, 12])], 0)).toBeCloseTo(1.05, 10)
  expect(paceAt(soFar, [trip('2026-03-09', '09:49', [0, 12])], 0)).toBe(1)
  // 40 min over 10 counts as 30: (30 + 30) / (10 + 30).
  expect(paceAt(soFar, [trip('2026-03-09', '09:00', [0, 40])], 0)).toBeCloseTo(1.5, 10)
  // A week before counts as much as the day before: (24 + 30) / (20 + 30).
  const twoDays = [trip('2026-03-03', '09:00', [0, 12]), trip('2026-03-09', '09:00', [0, 12])]
  expect(paceAt(soFar, twoDays, 0)).toBeCloseTo(1.08, 10)
})

test('5 min of profile time read in the 7 days before applies the pace too, and under 5 min of each doesn’t', () => {
  // The uneven line's profile gives 5 min from its first stop to its second, and 4 min from there to its third.
  const uneven = (serviceDay: string, passages: PastPassage[]) =>
    trip(serviceDay, '09:00', [], { line: 'uneven', passages })
  const overFour = [
    { position: 1, reached: 6 * 60 },
    { position: 2, reached: 12 * 60 },
  ]
  const overFive = [
    { position: 0, departed: 0 },
    { position: 1, reached: 6 * 60 },
  ]
  const departing = uneven('2026-03-10', [{ position: 0, departed: 0 }])

  // 6 min over the 5 min the day before: (6 + 30) / (5 + 30).
  expect(paceAt(departing, [uneven('2026-03-09', overFive)], 0)).toBeCloseTo(36 / 35, 10)
  expect(paceAt(departing, [uneven('2026-03-09', overFour)], 0)).toBe(1)
  // 4 min read today and 4 min the day before are 5 min of neither.
  expect(paceAt(uneven('2026-03-10', overFour), [uneven('2026-03-09', overFour)], 12)).toBe(1)
})
