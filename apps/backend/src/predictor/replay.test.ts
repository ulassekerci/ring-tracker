import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { DateTime } from 'luxon'
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from 'vitest'
import { loadData } from '../data/load.ts'
import { nightlyRun } from '../nightly-run/nightly-run.ts'
import { rangeOf } from './range.ts'
import { estimatesMessages, replayText } from './report.ts'

// The files as committed.
const data = loadData()

let db: TestDatabase

beforeAll(async () => {
  db = await createTestDatabase()
})

afterAll(async () => {
  await db.drop()
})

beforeEach(async () => {
  await db.sql`
    truncate observations, listings, blind_spots, last_successful_poll, trips, stop_passages, trip_fixes,
      service_day_fingerprints, nightly_runs, replay_results restart identity`
})

/** A time on campus, from its `YYYY-MM-DD HH:MM:SS`. */
const at = (clock: string) => new Date(`${clock.replace(' ', 'T')}+03:00`)

/** A nightly run as the timer starts it, at this time on campus, with the files as committed. */
const runAt = (clock: string) =>
  nightlyRun({ data, databaseUrl: db.url, now: () => DateTime.fromJSDate(at(clock)) })

/**
 * A tracked trip as the derivation leaves it: of the line with this id, on this service day, departing at this
 * HH:MM. `minutes` is how long after its departure time it departed its line's first stop and reached each of
 * the stops after it, as far as they are given. A null is a stop it has no time at. `fixes` are the fixes it
 * kept: each how many minutes after its departure time, and its progress along its line's path there in metres.
 */
async function tracked(
  day: string,
  line: string,
  clock: string,
  minutes: (number | null)[],
  { plate = '06 BK 1001', fixes = [] as [minutes: number, metres: number][] } = {},
) {
  const departure = at(`${day} ${clock}:00`)
  const after = (minutes: number) => new Date(departure.getTime() + minutes * 60_000)
  const trip = { service_day: day, line, departure, status: 'tracked', plate }
  const [{ id }] = await db.sql`
    insert into trips ${db.sql({ ...trip, started_at: departure, finished_at: null, ended: 'lost' })}
    returning id`
  const { stops } = data.lines.find(({ id }) => id === line)!
  const passages = minutes.flatMap((time, position) => {
    if (time === null) return []
    const times = position === 0 ? { departed_at: after(time) } : { reached_at: after(time) }
    return [{ trip_id: id, position, stop: stops[position], reached_at: null, departed_at: null, ...times }]
  })
  if (passages.length > 0) await db.sql`insert into stop_passages ${db.sql(passages)}`
  if (fixes.length > 0) {
    const row = {
      trip_id: id,
      times: db.sql.array(fixes.map(([minutes]) => after(minutes))),
      progress: db.sql.array(fixes.map(([, metres]) => metres), 701),
    }
    await db.sql`insert into trip_fixes ${db.sql(row)}`
  }
}

/** How far along its line's path a stop of Kahverengi is reached, in metres: 40 m before it, by its position. */
const reachedAlong = (position: number) => data.lines.find(({ id }) => id === 'brown')!.places[position]! - 40

/** Where Kahverengi's first stop is departed: 40 m along its path. */
const departedAlong = 40

/** What the replay found of Kahverengi in semester. */
const ofBrown = ({ results }: Awaited<ReturnType<typeof runAt>>['replay']) =>
  results.find(({ line, inSemester }) => line === 'brown' && inSemester)!

/**
 * What the results table holds: by a line's id and `in semester` or `out of semester`, how many trips the
 * replay scored and whether estimates show.
 */
const results = async () =>
  Object.fromEntries(
    (await db.sql`select line, in_semester, scored_trips, estimates_show from replay_results`).map((row) => [
      `${row.line} ${row.in_semester ? 'in' : 'out of'} semester`,
      [row.scored_trips, row.estimates_show],
    ]),
  )

test('the replay comes after the derivation: it scores a trip the same run derived', async () => {
  // Monday's 09:00 of Sarı-Kırmızı, as an earlier run left it.
  await tracked('2026-03-09', 'yellow-red', '09:00', [null, 1, 2])
  // Tuesday's is still in the record alone: a vehicle departs `a2Metro` and drives past the line's 3rd stop.
  const { path, places } = data.lines.find(({ id }) => id === 'yellow-red')!
  const [kolej, boteOutbound] = [places[1]!, places[2]!]
  const fixes: [clock: string, metres: number][] = [
    ['08:58:40', 100],
    ['08:59:00', kolej - 120],
    ['08:59:20', kolej - 20],
    ['08:59:40', kolej + 60],
    ['09:00:20', boteOutbound - 100],
    ['09:00:40', boteOutbound + 100],
  ]
  const plate = '06 BK 1001'
  await db.sql`insert into listings (plate, listed_at) values (${plate}, ${at('2026-03-10 08:52:00')})`
  const rows = fixes.map(([clock, metres]) => {
    const [lng, lat] = path.pointAt(metres)
    return { timestamp: at(`2026-03-10 ${clock}`), plate, lat, lng }
  })
  await db.sql`insert into observations ${db.sql(rows)}`

  await runAt('2026-03-11 06:05:00')

  expect((await results())['yellow-red in semester']).toEqual([1, false])
})

test('the replay scores each tracked trip as a ghost bus, on its arrival error at each stop, from the trips of earlier days only', async () => {
  // Kahverengi's 18:20 on three weekdays in semester.
  await tracked('2026-03-03', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2026-03-04', 'brown', '18:20', [1, 6, 9, 12])
  await tracked('2026-03-05', 'brown', '18:20', [1, 5, 8, 11])

  const { replay } = await runAt('2026-03-10 06:05:00')

  // The first has no trip before it, so no profile, and isn't scored. The second is estimated from the first
  // alone, 2 min early at each of its three stops, and the third from the median of both, on time at each.
  const brown = replay.results.find(({ line, inSemester }) => line === 'brown' && inSemester)
  expect(brown).toMatchObject({ scoredTrips: 2, p90: 2 })
  expect(replay.all).toMatchObject({ scoredTrips: 2, p90: 2 })
  expect(await results()).toMatchObject({ 'brown in semester': [2, false] })
})

test('it scores the tracked trips of the last 365 days, and learns from the ones before them too', async () => {
  // The morning of 2026-03-10: the day that just ended is 2026-03-09, and 365 days end with it from 2025-03-10.
  await tracked('2025-03-08', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2025-03-09', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2025-03-10', 'brown', '18:20', [1, 5, 8, 11])

  const { replay } = await runAt('2026-03-10 06:05:00')

  expect(replay.days).toEqual({ first: '2025-03-10', last: '2026-03-09' })
  // No semester of semesters.json covers March 2025.
  const brown = replay.results.find(({ line, inSemester }) => line === 'brown' && !inSemester)
  expect(brown).toMatchObject({ scoredTrips: 1, p90: 1 })
})

test('a line is scored in semester and out of semester apart, and every line has a result in both', async () => {
  // Two trips in Spring 2026 and two in Summer School 2026.
  await tracked('2026-03-03', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2026-03-04', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2026-07-21', 'brown', '18:20', [1, 3, 5, 7])
  await tracked('2026-07-22', 'brown', '18:20', [1, 3, 5, 7])

  const { replay } = await runAt('2026-08-03 06:05:00')

  // The first trip out of semester has none before it in that status, so it isn't scored.
  expect(
    replay.results.map(({ line, inSemester, scoredTrips, p90 }) => [line, inSemester, scoredTrips, p90]),
  ).toEqual([
    ['yellow-red', true, 0, null],
    ['yellow-red', false, 0, null],
    ['brown', true, 1, 0],
    ['brown', false, 1, 0],
    ['blue', true, 0, null],
    ['blue', false, 0, null],
    ['purple', true, 0, null],
    ['purple', false, 0, null],
    ['gray-day', true, 0, null],
    ['gray-day', false, 0, null],
    ['gray-night', true, 0, null],
    ['gray-night', false, 0, null],
  ])
  expect(await results()).toEqual({
    'yellow-red in semester': [0, false],
    'yellow-red out of semester': [0, false],
    'brown in semester': [1, false],
    'brown out of semester': [1, false],
    'blue in semester': [0, false],
    'blue out of semester': [0, false],
    'purple in semester': [0, false],
    'purple out of semester': [0, false],
    'gray-day in semester': [0, false],
    'gray-day out of semester': [0, false],
    'gray-night in semester': [0, false],
    'gray-night out of semester': [0, false],
  })
})

test('a ghost bus teaches the replay nothing and isn’t scored, and neither is a tracked trip that reached no stop', async () => {
  await tracked('2026-03-03', 'brown', '18:20', [1, 4, 7, 10])
  const ghostBus = {
    service_day: '2026-03-04',
    line: 'brown',
    departure: at('2026-03-04 18:20:00'),
    status: 'ghost_bus',
  }
  await db.sql`insert into trips ${db.sql(ghostBus)}`
  // It was lost before its second stop.
  await tracked('2026-03-05', 'brown', '18:20', [3])
  await tracked('2026-03-06', 'brown', '18:20', [1, 5, 8, 11])

  const { replay } = await runAt('2026-03-10 06:05:00')

  // The last trip alone is scored, 1 min early at each stop by the first trip, the only one that reached them.
  expect(replay.all).toMatchObject({ scoredTrips: 1, p90: 1 })
  expect(await results()).toMatchObject({ 'brown in semester': [1, false] })
})

test('the replay scores each tracked trip as a tracked bus too: from each of its fixes, on its arrival error at each stop ahead, with the pace', async () => {
  // Kahverengi's 18:20 on two weekdays in semester. The first is the second's profile: 10 min from stop to stop.
  await tracked('2026-03-03', 'brown', '18:20', [0, 10, 20, 30])
  await tracked('2026-03-04', 'brown', '18:20', [0, 12, 24, 36], {
    fixes: [
      [0, departedAlong],
      [12, reachedAlong(1)],
    ],
  })

  const { replay } = await runAt('2026-03-10 06:05:00')

  // From the fix it departs at, with nothing read, its pace is 1: the stops are estimated 10, 20 and 30 min
  // after the departure time, 2, 4 and 6 min early. The first of them is up to 10 min ahead.
  // From the fix it reaches the second stop at, its pace is (12 + 10) / (10 + 10): the two stops ahead are
  // estimated 11 and 22 min after the fix, 1 and 2 min early. Beyond 10 min that is 1, 2, 4 and 6 min.
  expect(ofBrown(replay).trackedP90.upTo10Min).toBeCloseTo(2, 10)
  expect(ofBrown(replay).trackedP90.beyond).toBeCloseTo(5.4, 10)
  expect(replay.all.trackedP90.upTo10Min).toBeCloseTo(2, 10)
  expect(replay.all.trackedP90.beyond).toBeCloseTo(5.4, 10)
  // As a ghost bus it is scored as before: 2, 4 and 6 min early.
  expect(ofBrown(replay)).toMatchObject({ scoredTrips: 1, p90: 5.6 })
})

test('a tracked trip with no fix is scored as a ghost bus alone', async () => {
  await tracked('2026-03-03', 'brown', '18:20', [0, 10, 20, 30])
  await tracked('2026-03-04', 'brown', '18:20', [0, 12, 24, 36])

  const { replay } = await runAt('2026-03-10 06:05:00')

  expect(ofBrown(replay)).toMatchObject({
    scoredTrips: 1,
    p90: 5.6,
    trackedP90: { upTo10Min: null, beyond: null },
  })
})

test('the pace of the replay reads the vehicle’s earlier trips that service day, on any line', async () => {
  // Both lines' profiles: 10 min from stop to stop.
  await tracked('2026-03-03', 'yellow-red', '17:38', [0, 10, 20, 30])
  await tracked('2026-03-03', 'brown', '18:20', [0, 10, 20, 30])
  // The vehicle takes 12 min over the first 10 of Sarı-Kırmızı, up to 17:50, then drives Kahverengi's 18:20 as
  // the profile has it.
  await tracked('2026-03-04', 'yellow-red', '17:38', [0, 12])
  await tracked('2026-03-04', 'brown', '18:20', [0, 10, 20, 30], { fixes: [[0, departedAlong]] })

  const { replay } = await runAt('2026-03-10 06:05:00')

  // At 18:20 that counts half: a pace of (6 + 10) / (5 + 10). The stops are estimated 10 ⅔, 21 ⅓ and 32 min
  // ahead, all beyond 10 min, and ⅔, 1 ⅓ and 2 min late.
  expect(ofBrown(replay).trackedP90.beyond).toBeCloseTo(4 / 3 + 0.8 * (2 / 3), 10)
})

test('and it is drawn towards the vehicle’s pace on the line over the 7 service days before', async () => {
  await tracked('2026-03-03', 'brown', '18:20', [0, 10, 20, 30])
  // The day after, the vehicle takes 12 min over each 10 of that profile: a pace of (36 + 30) / (30 + 30).
  await tracked('2026-03-04', 'brown', '18:20', [0, 12, 24, 36])
  // The third day's profile is the median of both, 11 min from stop to stop, and the vehicle takes 1.1 times that.
  await tracked('2026-03-05', 'brown', '18:20', [0, 12.1, 24.2, 36.3], { fixes: [[0, departedAlong]] })

  const { replay } = await runAt('2026-03-10 06:05:00')

  // With nothing read that day the pace is that 1.1, and each estimate is right.
  expect(ofBrown(replay).trackedP90.beyond).toBeCloseTo(0, 10)
})

/** The 11 service days from Monday 2025-03-03 on, out of semester and over a year before the summer of 2026. */
const longBefore = Array.from({ length: 11 }, (_, i) => `2025-03-${String(3 + i).padStart(2, '0')}`)

/**
 * A line's 18:20 on each of those days, which are all the past trips a departure of the summer of 2026 has
 * within 30 min of 18:20. Eleven, so the p10, p50 and p90 of their times are the 2nd, the 6th and the 10th in
 * their order: they reach the line's second stop 3, 5 and 8 min after the departure time, and its third 11, 15
 * and 21 min after it.
 */
async function longBeforeTrips(line: string) {
  const toSecondStop = [5, 2, 4, 9, 3, 5, 4, 8, 5, 6, 4]
  const toThirdStop = [15, 9, 13, 23, 11, 15, 13, 21, 15, 17, 13]
  for (const [i, day] of longBefore.entries()) {
    await tracked(day, line, '18:20', [0, toSecondStop[i]!, toThirdStop[i]!])
  }
}

/** The HH:MM this many minutes after 17:50. */
const after1750 = (minutes: number) => DateTime.fromISO('17:50').plus({ minutes }).toFormat('HH:mm')

/** The factors the results table holds for a line in or out of semester. */
async function storedFactors(line: string, inSemester: boolean) {
  const [row] = await db.sql`select * from replay_results where line = ${line} and in_semester = ${inSemester}`
  const factors = (bus: string, horizon: string) => ({
    low: row![`${bus}_f_low_${horizon}`],
    high: row![`${bus}_f_high_${horizon}`],
  })
  return {
    ghost: { upTo10Min: factors('ghost', 'up_to_10_min'), beyond: factors('ghost', 'beyond') },
    tracked: { upTo10Min: factors('tracked', 'up_to_10_min'), beyond: factors('tracked', 'beyond') },
  }
}

test('the replay fits the factors of a ghost bus’s range so that each end misses one arrival in ten, apart for stops up to 10 min into the trip and beyond', async () => {
  await longBeforeTrips('brown')
  // Eleven trips of one summer day, each estimated from those: the second stop 5 min after the departure time,
  // with a low side 2 min wide and a high side 3 min wide, and the third 15 min after it, with 4 and 6 min.
  const toSecondStop = [1, 2, 3, 4, 5, 5, 5, 6.5, 8, 8.6, 11]
  const toThirdStop = [3, 7, 11, 13, 15, 15, 15, 16.5, 18, 21, 24]
  for (const i of toSecondStop.keys()) {
    await tracked('2026-07-21', 'brown', after1750(6 * i), [0, toSecondStop[i]!, toThirdStop[i]!])
  }

  const { replay } = await runAt('2026-08-03 06:05:00')

  // At the second stop four came early, by 2, 1.5, 1 and 0.5 low sides, and four late, by 0.5, 1, 1.2 and 2
  // high sides. The 10th of the eleven in their order is 1.5 and 1.2, which leaves one beyond each end.
  // At the third stop it is 3, 2, 1 and 0.5 low sides, and 0.25, 0.5, 1 and 1.5 high sides.
  const fitted = { upTo10Min: { low: 1.5, high: 1.2 }, beyond: { low: 2, high: 1 } }
  expect(replay.all.ranges.ghost.upTo10Min.factors).toEqual(fitted.upTo10Min)
  expect(replay.all.ranges.ghost.beyond.factors).toEqual(fitted.beyond)
  expect((await storedFactors('brown', false)).ghost).toEqual(fitted)
})

test('it fits a tracked bus’s factors on its estimates from each fix: the range’s sides are stretched by the pace, and the horizon is counted from the fix', async () => {
  // From the second stop to the third those eleven took 8, 10 and 13 min: a low side 2 min wide, and a high
  // side 3 min wide.
  await longBeforeTrips('brown')
  // Eleven trips of one summer day, each by another vehicle, with a fix where it reaches the second stop, 2 min
  // after its departure time. That is over a stretch of 5 min, so its pace is (2 + 10) / (5 + 10), and the third
  // stop is estimated 0.8 × 10 min ahead: 10 min after the departure time, with sides of 1.6 and 2.4 min.
  const toThirdStop = [6.8, 7.6, 8.4, 9.2, 10, 10, 10, 10.6, 11.2, 11.8, 13.6]
  for (const [i, minutes] of toThirdStop.entries()) {
    await tracked('2026-07-21', 'brown', after1750(6 * i), [0, 2, minutes], {
      plate: `06 BK ${1001 + i}`,
      fixes: [[2, reachedAlong(1)]],
    })
  }

  const { replay } = await runAt('2026-08-03 06:05:00')

  // Four came early, by 2, 1.5, 1 and 0.5 low sides, and four late, by 0.25, 0.5, 0.75 and 1.5 high sides.
  const { ghost, tracked: asTracked } = replay.all.ranges
  expect(asTracked.upTo10Min).toMatchObject({ factors: { low: 1.5, high: 0.75 }, estimates: 11, inside: 9 })
  // The range those factors build around the estimate, as it is at the fix, takes in all but the first and the
  // last of the eleven: it runs from 7.6 to 11.8 min after the departure time.
  const range = rangeOf({
    estimate: 10 * 60,
    spread: { low: 2 * 60, high: 3 * 60 },
    factors: asTracked.upTo10Min.factors,
    pace: 0.8,
    now: 2 * 60,
  })
  expect(range.from / 60).toBeCloseTo(7.6, 10)
  expect(range.to / 60).toBeCloseTo(11.8, 10)
  // The profile puts the third stop 15 min into the trip, which is beyond 10 min for a ghost bus. For a tracked
  // bus it is 8 min ahead of the fix.
  expect(ghost.beyond.estimates).toBe(11)
  // No tracked bus's estimate is beyond 10 min, and with no arrivals both factors are 1.
  expect(asTracked.beyond).toMatchObject({ factors: { low: 1, high: 1 }, estimates: 0 })
  expect((await storedFactors('brown', false)).tracked).toEqual({
    upTo10Min: { low: 1.5, high: 0.75 },
    beyond: { low: 1, high: 1 },
  })
})

test('a line and semester status with under 30 trips in a horizon gets the pooled factors, fitted on every line and status as one', async () => {
  await longBeforeTrips('brown')
  await longBeforeTrips('purple')
  // One summer day, every trip 2 min after the one before. Each is estimated at its second stop 5 min after its
  // departure time, with a low side 2 min wide and a high side 3 min wide.
  const summerTrips = async (line: string, toSecondStop: number[]) => {
    for (const [i, minutes] of toSecondStop.entries()) {
      await tracked('2026-07-21', line, after1750(2 * i), [0, minutes])
    }
  }
  const onTime = (trips: number) => Array.from({ length: trips }, () => 5)
  // Kahverengi has 30: four came early by 2 low sides, and four late by 1 high side.
  await summerTrips('brown', [1, 1, 1, 1, 8, 8, 8, 8, ...onTime(22)])
  // Mor has 29: four came late by 2 high sides.
  await summerTrips('purple', [11, 11, 11, 11, ...onTime(25)])

  const { replay } = await runAt('2026-08-03 06:05:00')

  // Of the 59 as one, 4 came before their estimates and 8 after: the one in ten that is left out reaches the
  // four at 1 high side, and none of the early ones.
  const pooled = { low: 0, high: 1 }
  // An arrival is counted inside by the factors its line and status gets.
  expect(replay.all.ranges.ghost.upTo10Min).toMatchObject({ factors: pooled, estimates: 59, inside: 55 })
  const found = (id: string, inSemester: boolean) =>
    replay.results.find((result) => result.line === id && result.inSemester === inSemester)!.ranges.ghost.upTo10Min
  // Kahverengi's own leave out none of its four at 2 low sides or its four at 1 high side.
  expect(found('brown', false)).toEqual({ factors: { low: 2, high: 1 }, pooled: false, estimates: 30, inside: 30 })
  // Mor's own high factor would be 2.
  expect(found('purple', false)).toEqual({ factors: pooled, pooled: true, estimates: 29, inside: 25 })
  expect(found('blue', true)).toEqual({ factors: pooled, pooled: true, estimates: 0, inside: 0 })
  expect((await storedFactors('brown', false)).ghost.upTo10Min).toEqual({ low: 2, high: 1 })
  expect((await storedFactors('purple', false)).ghost.upTo10Min).toEqual(pooled)
  expect((await storedFactors('blue', true)).ghost.upTo10Min).toEqual(pooled)
})

/** The service days from `first` on, this many. */
const daysFrom = (first: string, count: number) =>
  Array.from({ length: count }, (_, i) => DateTime.fromISO(first).plus({ days: i }).toISODate()!)

test('a line and semester status starts showing estimates at 30 scored trips, and stops only under 20', async () => {
  // Kahverengi's 18:20 on 31 days of Spring 2026, the first of which has no trip before it to be scored by.
  const days = daysFrom('2026-02-16', 31)
  const track = async (some: string[]) => {
    for (const day of some) await tracked(day, 'brown', '18:20', [1, 4, 7, 10])
  }
  const untrack = (some: string[]) => db.sql`delete from trips where service_day in ${db.sql(some)}`
  /** What a run on the morning of 2026-03-20 leaves of Kahverengi in semester. */
  const afterARun = async () => {
    await runAt('2026-03-20 06:05:00')
    return (await results())['brown in semester']
  }

  await track(days.slice(0, 30))
  expect(await afterARun()).toEqual([29, false])
  await track(days.slice(30))
  expect(await afterARun()).toEqual([30, true])

  await untrack(days.slice(30))
  expect(await afterARun()).toEqual([29, true])
  await untrack(days.slice(21))
  expect(await afterARun()).toEqual([20, true])
  await untrack(days.slice(20))
  expect(await afterARun()).toEqual([19, false])

  await track(days.slice(20, 21))
  expect(await afterARun()).toEqual([20, false])
  await track(days.slice(21, 30))
  expect(await afterARun()).toEqual([29, false])
  await track(days.slice(30))
  expect(await afterARun()).toEqual([30, true])
})

test('a run sends a message for each line and semester status that starts or stops showing estimates, with its trip count, and a run that changes nothing sends none', async () => {
  // Kahverengi's 18:20 on 31 days of Spring 2026, the first of which has no trip before it to be scored by.
  const days = daysFrom('2026-02-16', 31)
  for (const day of days) await tracked(day, 'brown', '18:20', [1, 4, 7, 10])
  const messagesOfARun = async () => estimatesMessages((await runAt('2026-03-20 06:05:00')).replay)

  expect(await messagesOfARun()).toEqual(['Kahverengi Ring starts showing estimates in semester, with 30 scored trips.'])
  expect(await messagesOfARun()).toEqual([])

  await db.sql`delete from trips where service_day in ${db.sql(days.slice(20))}`
  expect(await messagesOfARun()).toEqual(['Kahverengi Ring stops showing estimates in semester, with 19 scored trips.'])
  expect(await messagesOfARun()).toEqual([])
})

test('the results are written with everything else a run writes: a run that crashes leaves them as they were', async () => {
  await tracked('2026-03-03', 'brown', '18:20', [1, 4, 7, 10])
  await tracked('2026-03-04', 'brown', '18:20', [1, 4, 7, 10])
  await runAt('2026-03-10 06:05:00')
  expect(await results()).toMatchObject({ 'brown in semester': [1, false] })

  // The next run has one more trip to score, and Postgres refuses the row that says it finished.
  await tracked('2026-03-05', 'brown', '18:20', [1, 4, 7, 10])
  await db.sql`
    create function refuse() returns trigger language plpgsql as $$
    begin raise exception 'the disk is full'; end $$`
  await db.sql`create trigger refuse before insert on nightly_runs for each row execute function refuse()`
  const mend = () => db.sql`drop function if exists refuse cascade`
  onTestFinished(async () => {
    await mend()
  })
  await expect(runAt('2026-03-11 06:05:00')).rejects.toThrow('the disk is full')

  expect(await results()).toMatchObject({ 'brown in semester': [1, false] })

  await mend()
  await runAt('2026-03-12 06:05:00')
  expect(await results()).toMatchObject({ 'brown in semester': [2, false] })
})

test('the replay’s report is each line in semester and out of it: its scored trips, their arrival error as ghost buses and as tracked buses, and whether its estimates show, then the factors of their ranges and the share of arrivals inside', async () => {
  // Each of Kahverengi's 34 scored trips reaches its three stops when the trips before it did, up to 10 min
  // into the trip. The first four have under 5 trips before them, and so no range. The other 30 are each inside
  // a range that is 0 wide, and its own factors are 0.
  for (const day of daysFrom('2026-02-16', 35)) await tracked(day, 'brown', '18:20', [1, 4, 7, 10])
  for (const day of longBefore.slice(0, 5)) await tracked(day, 'yellow-red', '09:00', [1, 4, 7, 10, 12])
  // From the fix it departs at, 1 min after its departure time, its stops are estimated 3, 6, 9 and 11 min
  // ahead, each 2 min early. The five trips before it are as one, which makes every range 0 wide, so no arrival
  // is inside, and no high factor would take one in: a factor that nothing is fitted on is 1.
  await tracked('2026-07-22', 'yellow-red', '09:00', [1, 6, 9, 12, 14], { fixes: [[1, 40]] })

  const { replay } = await runAt('2026-08-03 06:05:00')

  // The factors are fitted on the estimates that have a range: three of each of Kahverengi's 30.
  expect(ofBrown(replay).ranges.ghost.upTo10Min).toMatchObject({ pooled: false, estimates: 90, inside: 90 })
  expect(replayText(replay).split('\n')).toEqual([
    'The replay of 2025-08-03..2026-08-02, each tracked trip as a ghost bus and as a tracked bus, by its arrival error p90:',
    '                                    scored trips  as a ghost bus  tracked, up to 10 min ahead  tracked, beyond  estimates',
    "Sarı-Kırmızı Ring  in semester                 0                                                                don't show",
    "Sarı-Kırmızı Ring  out of semester             1        2.00 min                     2.00 min         2.00 min  don't show",
    'Kahverengi Ring    in semester                34        0.00 min                                                show',
    "Kahverengi Ring    out of semester             0                                                                don't show",
    "Lacivert Ring      in semester                 0                                                                don't show",
    "Lacivert Ring      out of semester             0                                                                don't show",
    "Mor Ring           in semester                 0                                                                don't show",
    "Mor Ring           out of semester             0                                                                don't show",
    "Gri Ring Sabah     in semester                 0                                                                don't show",
    "Gri Ring Sabah     out of semester             0                                                                don't show",
    "Gri Ring Akşam     in semester                 0                                                                don't show",
    "Gri Ring Akşam     out of semester             0                                                                don't show",
    'all                                           35        0.00 min                     2.00 min         2.00 min',
    'The ranges of those estimates, by their factors, f_low / f_high, and the share of arrivals inside the range:',
    '                                    ghost bus, up to 10 min  inside  ghost bus, beyond   inside  tracked, up to 10 min ahead  inside  tracked, beyond     inside',
    'Sarı-Kırmızı Ring  in semester      0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Sarı-Kırmızı Ring  out of semester  0.00 / 0.00 pooled         0.0%  0.00 / 1.00 pooled    0.0%  0.00 / 1.00 pooled             0.0%  0.00 / 1.00 pooled    0.0%',
    'Kahverengi Ring    in semester      0.00 / 0.00              100.0%  0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Kahverengi Ring    out of semester  0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Lacivert Ring      in semester      0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Lacivert Ring      out of semester  0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Mor Ring           in semester      0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Mor Ring           out of semester  0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Gri Ring Sabah     in semester      0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Gri Ring Sabah     out of semester  0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Gri Ring Akşam     in semester      0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'Gri Ring Akşam     out of semester  0.00 / 0.00 pooled               0.00 / 1.00 pooled          0.00 / 1.00 pooled                   0.00 / 1.00 pooled',
    'all                                 0.00 / 0.00               96.8%  0.00 / 1.00           0.0%  0.00 / 1.00                    0.0%  0.00 / 1.00           0.0%',
    expect.stringMatching(/^The replay took \d+ s\.$/),
  ])
})
