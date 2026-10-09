import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { DateTime } from 'luxon'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { loadData, ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import { deriveTrips } from './derive.ts'
import { reportText } from './report.ts'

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
  await db.sql`truncate observations, listings, blind_spots, last_successful_poll, trips restart identity`
})

/**
 * The service day most tests are on: Tuesday 10 March 2026, a weekday in semester, on the default schedule.
 * Sarı-Kırmızı departs every 20 min from 09:00 to 16:40, then at 17:05 and 17:35, Lacivert every 30 min
 * from 18:00, Kahverengi every 20 min from 18:20 and Mor from 20:30.
 */
const tuesday = '2026-03-10'

/**
 * A time of that Tuesday, from its HH:MM:SS. `+1 HH:MM:SS` is that time of the 11th, and
 * `2026-03-14 HH:MM:SS` that time of the date it names.
 */
const at = (clock: string) => {
  if (clock.startsWith('+1 ')) return new Date(`2026-03-11T${clock.slice(3)}+03:00`)
  const [time, date = tuesday] = clock.split(' ').reverse()
  return new Date(`${date}T${time}+03:00`)
}

/** Where a fix is. */
type LatLng = [lat: number, lng: number]

/**
 * The places along a line's path, by the line's id: `metres` from its first stop, or, below zero, that far
 * before its last, which is its first again.
 */
const along = (id: string) => {
  const { path } = data.lines.find((line) => line.id === id)!
  return (metres: number): LatLng => {
    const [lng, lat] = path.pointAt(metres < 0 ? path.length + metres : metres)
    return [lat, lng]
  }
}

/** Sarı-Kırmızı's path, from `a2Metro` round to it: 12.6 km, with `doguYurtlar` 7,900 m along. */
const sariKirmizi = along('yellow-red')
/** Kahverengi's path, from `a1Kapisi` round to it: 4.9 km. */
const kahverengi = along('brown')
/** Lacivert's path, from `doguYurtlar` round to it: 8.2 km. */
const lacivert = along('blue')
/** Mor's path, from `a1Kapisi` round to it: 11.5 km. It parts from Kahverengi's 1,600 m along. */
const mor = along('purple')
/** Gri Sabah's path, from `a2Metro` round to it: 16.7 km, with `a1Kapisi` 9,685 m along. */
const griSabah = along('gray-day')

/** Two places inside the garage polygon, 460 m from `a2Metro`. */
const yard: LatLng[] = [[39.90525, 32.7707], [39.9052, 32.7706]] // prettier-ignore
/** Two more by its edge, within 25 m of Sarı-Kırmızı's path on its way back, 12.1 km along. */
const yardEdge: LatLng[] = [[39.904, 32.7701], [39.9041, 32.7702]] // prettier-ignore

/**
 * The files as committed, with a timetable made up for every day: these departures, each a line's id and an
 * HH:MM, with windows from 3 min before to `late` min after. Nothing checks it as the loader would.
 */
const withTimetable = (departures: [line: string, time: string][], late = 10): Data => ({
  ...data,
  serviceDay: (date) => ({
    date,
    dayType: 'weekday',
    noTimetable: null,
    departures: departures.map(([id, clock]) => {
      const time = ServiceTime.fromFormat(clock, 'HH:mm')!
      return {
        line: data.lines.find((line) => line.id === id)!,
        time,
        window: { from: time.minus({ minutes: 3 }), to: time.plus({ minutes: late }) },
      }
    }),
  }),
})

/** The record's rows, written as the logger writes them. */
const record = {
  /** A listing opens. */
  async listed(plate: string, clock: string) {
    await db.sql`insert into listings (plate, listed_at) values (${plate}, ${at(clock)})`
  },
  /** The open listing of a vehicle closes: `clock` is the last poll that showed it. */
  async unlisted(plate: string, clock: string) {
    await db.sql`
      update listings set unlisted_at = ${at(clock)} where plate = ${plate} and unlisted_at is null`
  },
  /**
   * A vehicle's new fixes: each the clock of the poll that showed it first, and where it is. `fields` are
   * what else upstream gave each: `ago` is in minutes.
   */
  async fixes(
    plate: string,
    fixes: [clock: string, place: LatLng][],
    fields: { ago?: number; clr?: string; key?: string } = {},
  ) {
    const rows = fixes.map(([clock, [lat, lng]]) => ({ timestamp: at(clock), plate, lat, lng, ...fields }))
    await db.sql`insert into observations ${db.sql(rows)}`
  },
  /**
   * The first successful poll after a blind spot, as the logger writes it: the blind spot's row, the open
   * listings closed at its start, and a new listing with a fix for each vehicle upstream lists then.
   */
  async blindSpot(startedAt: string, endedAt: string, listedAfter: { [plate: string]: LatLng } = {}) {
    await db.sql`
      insert into blind_spots (started_at, ended_at, why)
      values (${at(startedAt)}, ${at(endedAt)}, 'upstream')`
    await db.sql`update listings set unlisted_at = ${at(startedAt)} where unlisted_at is null`
    for (const [plate, place] of Object.entries(listedAfter)) {
      await record.listed(plate, endedAt)
      await record.fixes(plate, [[endedAt, place]])
    }
  },
}

/** Derives the Tuesday, or the service days from `from` to `to`, with the files as committed or with `files`. */
const derive = ({ from = tuesday, to, files = data }: { from?: string; to?: string; files?: Data } = {}) =>
  deriveTrips({ data: files, databaseUrl: db.url, from, to: to ?? from })

/** The clock a time of the trips table shows on campus. */
const clockOf = (time: Date | null) =>
  time && DateTime.fromJSDate(time, { zone: 'Europe/Istanbul' }).toFormat('HH:mm:ss')

/** What the trips table holds of a departure of the Tuesday: of the line with this id, at this HH:MM. */
async function trip(line: string, departure: string) {
  const rows = await db.sql`
    select status, plate, started_at, finished_at, ended from trips
    where service_day = ${tuesday} and line = ${line} and departure = ${at(`${departure}:00`)}`
  return rows.map((row) => ({
    status: row.status,
    plate: row.plate,
    startedAt: clockOf(row.started_at),
    finishedAt: clockOf(row.finished_at),
    ended: row.ended,
  }))
}

/** A departure no vehicle drove. */
const noTrip = { plate: null, startedAt: null, finishedAt: null, ended: null }
const ghostBus = { status: 'ghost_bus', ...noTrip }
const blind = { status: 'blind', ...noTrip }

test('a vehicle that leaves a first stop inside a departure’s window drives it, from its leave-event to its arrival', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    // Still within 150 m of `a2Metro`.
    ['08:59:00', sariKirmizi(100)],
    ['08:59:20', sariKirmizi(400)],
    ['09:14:00', sariKirmizi(7900)],
    // Not back within 200 m yet.
    ['09:24:40', sariKirmizi(-300)],
    ['09:25:00', sariKirmizi(-100)],
    ['09:25:20', sariKirmizi(0)],
  ])
  await record.unlisted('06 BK 1001', '09:26:00')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '08:59:20', finishedAt: '09:25:00', ended: 'arrived' },
  ])
  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
})

/** A vehicle listed at `a2Metro`, that leaves it at `clock` and drives on, past `boteOutbound` 990 m along. */
async function leavesA2Metro(plate: string, clock: string) {
  const time = DateTime.fromJSDate(at(clock), { zone: 'Europe/Istanbul' })
  const before = (seconds: number) => time.minus({ seconds }).toFormat('HH:mm:ss')
  await record.listed(plate, before(300))
  await record.fixes(plate, [
    [before(20), sariKirmizi(0)],
    [clock, sariKirmizi(400)],
    [time.plus({ seconds: 40 }).toFormat('HH:mm:ss'), sariKirmizi(1200)],
  ])
}

test('a leave-event outside every window is no start, with no fallback', async () => {
  // The 09:00's window closes at 09:10, and the 09:20's opens at 09:17.
  await leavesA2Metro('06 BK 1001', '09:13:00')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
})

test('a window holds its first second and its last', async () => {
  // The 09:00's window closes at 09:10, the 09:20's runs from 09:17 to 09:30, and the 09:40's opens at 09:37.
  await leavesA2Metro('06 BK 1001', '09:10:00')
  await leavesA2Metro('06 BK 1002', '09:30:01')
  await leavesA2Metro('06 BK 1003', '09:37:00')

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ plate: '06 BK 1001', startedAt: '09:10:00' }])
  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
  expect(await trip('yellow-red', '09:40')).toMatchObject([{ plate: '06 BK 1003', startedAt: '09:37:00' }])
})

test('a vehicle that is first seen away from the first stop starts nothing', async () => {
  await record.listed('06 BK 1001', '08:59:00')
  await record.fixes('06 BK 1001', [
    ['08:59:00', sariKirmizi(400)],
    ['08:59:20', sariKirmizi(800)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
})

test('a departure that has a start isn’t started again', async () => {
  await leavesA2Metro('06 BK 1001', '08:59:00')
  await leavesA2Metro('06 BK 1002', '09:02:00')

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ plate: '06 BK 1001', startedAt: '08:59:00' }])
  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
})

test('of two departures of one line whose windows hold a leave-event, the nearer is started', async () => {
  // Both windows hold 10:02 to 10:10.
  const files = withTimetable([['yellow-red', '10:00'], ['yellow-red', '10:05']]) // prettier-ignore
  await leavesA2Metro('06 BK 1001', '10:03:00')

  await derive({ files })

  expect(await trip('yellow-red', '10:00')).toEqual([ghostBus])
  expect(await trip('yellow-red', '10:05')).toMatchObject([{ plate: '06 BK 1001' }])
})

test('when both are as near, the earlier is started, and the next vehicle starts the later', async () => {
  const files = withTimetable([['yellow-red', '10:00'], ['yellow-red', '10:05']]) // prettier-ignore
  await leavesA2Metro('06 BK 1001', '10:02:30')
  await leavesA2Metro('06 BK 1002', '10:02:50')

  await derive({ files })

  expect(await trip('yellow-red', '10:00')).toMatchObject([{ plate: '06 BK 1001' }])
  expect(await trip('yellow-red', '10:05')).toMatchObject([{ plate: '06 BK 1002' }])
})

test('a leave-event that two lines’ windows hold is refused and flagged', async () => {
  // Both start at `a1Kapisi`. The loader would have rejected this timetable.
  const files = withTimetable([['brown', '18:20'], ['purple', '18:25']]) // prettier-ignore
  await record.listed('06 BK 1001', '18:15:00')
  await record.fixes('06 BK 1001', [
    ['18:22:40', kahverengi(0)],
    ['18:23:00', kahverengi(400)],
  ])

  const report = await derive({ files })

  expect(await trip('brown', '18:20')).toEqual([ghostBus])
  expect(await trip('purple', '18:25')).toEqual([ghostBus])
  expect(reportText(report).split('\n').slice(-2)).toEqual([
    '1 leave-event refused, in the windows of more than one line:',
    '  2026-03-10 18:23:00  06 BK 1001 at a1Kapisi: Kahverengi Ring, Mor Ring',
  ])
})

const lost = { status: 'tracked', finishedAt: null, ended: 'lost' }

test('a vehicle back from a trip starts the next departure', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:10:00', sariKirmizi(7900)],
    ['09:18:00', sariKirmizi(-100)],
    ['09:18:20', sariKirmizi(0)],
    ['09:19:00', sariKirmizi(400)],
    ['09:19:40', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ plate: '06 BK 1001', finishedAt: '09:18:00' }])
  expect(await trip('yellow-red', '09:20')).toMatchObject([{ plate: '06 BK 1001', startedAt: '09:19:00' }])
})

test('a trip whose listing closes before it arrives is lost, and has no arrival', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:04:00', sariKirmizi(3000)],
  ])
  await record.unlisted('06 BK 1001', '09:04:10')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a trip its vehicle is still on when the service day ends is lost', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:04:00', sariKirmizi(3000)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a listing that was open at 06:00 is carried into the day', async () => {
  await record.listed('06 BK 1001', '2026-03-09 23:50:00')
  await record.fixes('06 BK 1001', [
    ['2026-03-09 23:50:00', sariKirmizi(0)],
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['08:59:40', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ plate: '06 BK 1001', startedAt: '08:59:00' }])
})

/** A vehicle on the 17:35 Sarı-Kırmızı, from its leave-event at 17:36 to `doguYurtlar`, which it reaches at `clock`. */
async function drivesToDoguYurtlar(plate: string, clock: string) {
  await record.listed(plate, '17:28:00')
  await record.fixes(plate, [
    ['17:35:40', sariKirmizi(0)],
    ['17:36:00', sariKirmizi(400)],
    ['17:36:40', sariKirmizi(1200)],
    [clock, sariKirmizi(7900)],
  ])
}

test('a vehicle on a trip that leaves another line’s first stop starts nothing there', async () => {
  // Lacivert starts at `doguYurtlar`, and its 18:00's window opens at 17:57.
  await drivesToDoguYurtlar('06 BK 1001', '17:59:40')
  await record.fixes('06 BK 1001', [['18:00:00', sariKirmizi(8300)]])

  await derive()

  expect(await trip('yellow-red', '17:35')).toMatchObject([{ plate: '06 BK 1001' }])
  expect(await trip('blue', '18:00')).toEqual([ghostBus])
})

test('40 min after its start a trip no longer keeps its vehicle from starting, and ends lost where it does', async () => {
  await drivesToDoguYurtlar('06 BK 1001', '18:29:40')
  await record.fixes('06 BK 1001', [
    ['18:30:00', sariKirmizi(8300)],
    // Past `kkm`, Lacivert's 3rd stop, on the road the two lines share.
    ['18:30:40', sariKirmizi(8800)],
  ])

  await derive()

  expect(await trip('blue', '18:30')).toMatchObject([{ plate: '06 BK 1001', startedAt: '18:30:00' }])
  expect(await trip('yellow-red', '17:35')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '17:36:00' }])
})

test('a trip whose listing closed doesn’t keep its vehicle from starting', async () => {
  await drivesToDoguYurtlar('06 BK 1001', '17:40:00')
  await record.unlisted('06 BK 1001', '17:40:10')
  // Over 15 min later, so the trip doesn't resume.
  await record.listed('06 BK 1001', '17:59:40')
  await record.fixes('06 BK 1001', [
    ['17:59:40', lacivert(0)],
    ['18:00:00', lacivert(400)],
    ['18:00:40', lacivert(900)],
  ])

  await derive()

  expect(await trip('blue', '18:00')).toMatchObject([{ plate: '06 BK 1001', startedAt: '18:00:00' }])
})

test('a Lacivert start doesn’t keep its vehicle from starting another departure', async () => {
  // Only these two lines run, so no other line passes `doguYurtlar`, and the road the vehicle takes isn't read.
  const files = withTimetable([['blue', '18:00'], ['brown', '18:20']]) // prettier-ignore
  await record.listed('06 BK 1001', '17:52:00')
  await record.fixes('06 BK 1001', [
    ['18:00:40', lacivert(0)],
    ['18:01:00', lacivert(400)],
    ['18:01:40', lacivert(900)],
    // `a1Kapisi`, where Kahverengi starts. Its 18:20's window opens at 18:17.
    ['18:20:40', kahverengi(0)],
    ['18:21:00', kahverengi(400)],
    ['18:22:40', kahverengi(1400)],
  ])

  await derive({ files })

  expect(await trip('blue', '18:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '18:01:00' }])
  expect(await trip('brown', '18:20')).toMatchObject([{ plate: '06 BK 1001', startedAt: '18:21:00' }])
})

/** A vehicle on the 09:00 Sarı-Kırmızı from its leave-event at 08:59, whose listing closes 3 km along at 09:04:10. */
async function lostAfter3Km(plate: string) {
  await record.listed(plate, '08:52:00')
  await record.fixes(plate, [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:04:00', sariKirmizi(3000)],
  ])
  await record.unlisted(plate, '09:04:10')
}

test('a lost trip resumes when its vehicle is listed again ahead on its line’s path, and arrives', async () => {
  await lostAfter3Km('06 BK 1001')
  await record.listed('06 BK 1001', '09:12:00')
  await record.fixes('06 BK 1001', [
    ['09:12:00', sariKirmizi(7000)],
    ['09:20:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '08:59:00', finishedAt: '09:20:00', ended: 'arrived' },
  ])
})

test('a trip that resumes can be lost again', async () => {
  await lostAfter3Km('06 BK 1001')
  await record.listed('06 BK 1001', '09:12:00')
  await record.fixes('06 BK 1001', [['09:12:00', sariKirmizi(7000)]])
  await record.unlisted('06 BK 1001', '09:13:00')
  // Over 15 min later.
  await record.listed('06 BK 1001', '09:30:00')
  await record.fixes('06 BK 1001', [
    ['09:30:00', sariKirmizi(9000)],
    ['09:35:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a lost trip doesn’t resume when its vehicle is listed again over 15 min after', async () => {
  await lostAfter3Km('06 BK 1001')
  await record.listed('06 BK 1001', '09:19:20')
  await record.fixes('06 BK 1001', [
    ['09:19:20', sariKirmizi(7000)],
    ['09:27:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a lost trip doesn’t resume when its vehicle is listed again off its line’s path', async () => {
  await lostAfter3Km('06 BK 1001')
  await record.listed('06 BK 1001', '09:12:00')
  await record.fixes('06 BK 1001', [
    // `a1Kapisi` is 690 m from Sarı-Kırmızı's path.
    ['09:12:00', kahverengi(0)],
    ['09:13:00', sariKirmizi(7000)],
    ['09:20:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a lost trip doesn’t resume when its vehicle is listed again at its first stop: it had arrived by then', async () => {
  await lostAfter3Km('06 BK 1001')
  await record.listed('06 BK 1001', '09:12:00')
  await record.fixes('06 BK 1001', [
    ['09:12:00', sariKirmizi(-100)],
    // Outside every window.
    ['09:13:00', sariKirmizi(400)],
    ['09:14:00', sariKirmizi(0)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a trip that was lost within 200 m of its first stop, and resumed further on, arrives when it is back', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    // 172 m from `a2Metro`: it has left, and is not yet further than a trip arrives within.
    ['08:59:00', sariKirmizi(250)],
  ])
  await record.unlisted('06 BK 1001', '08:59:10')
  await record.listed('06 BK 1001', '09:12:00')
  await record.fixes('06 BK 1001', [
    ['09:12:00', sariKirmizi(7000)],
    ['09:20:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '08:59:00', finishedAt: '09:20:00', ended: 'arrived' },
  ])
})

test('a trip that resumes keeps its vehicle from starting again, for 40 min from its start', async () => {
  await drivesToDoguYurtlar('06 BK 1001', '17:50:00')
  await record.unlisted('06 BK 1001', '17:50:10')
  await record.listed('06 BK 1001', '17:59:40')
  await record.fixes('06 BK 1001', [
    ['17:59:40', sariKirmizi(7900)],
    ['18:00:00', sariKirmizi(8300)],
  ])

  await derive()

  expect(await trip('blue', '18:00')).toEqual([ghostBus])
})

test('the 40 min of a trip that resumed still count from its start', async () => {
  await drivesToDoguYurtlar('06 BK 1001', '18:00:00')
  await record.unlisted('06 BK 1001', '18:00:10')
  // It resumes at 18:10, 34 min after its start, and leaves `doguYurtlar` 20 min after that.
  await record.listed('06 BK 1001', '18:10:00')
  await record.fixes('06 BK 1001', [
    ['18:10:00', sariKirmizi(7900)],
    ['18:29:40', sariKirmizi(7900)],
    ['18:30:00', sariKirmizi(8300)],
    ['18:30:40', sariKirmizi(8800)],
  ])

  await derive()

  expect(await trip('blue', '18:30')).toMatchObject([{ plate: '06 BK 1001', startedAt: '18:30:00' }])
  expect(await trip('yellow-red', '17:35')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '17:36:00' }])
})

test('a trip whose vehicle is in the garage before it arrives is lost', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:00:00', sariKirmizi(1200)],
    ['09:05:00', yard[0]],
    ['09:07:30', yard[1]],
    ['09:12:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a stay of under 2 min inside the garage polygon doesn’t lose a trip', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:00:00', sariKirmizi(1200)],
    ['09:05:00', yard[0]],
    ['09:06:00', yard[1]],
    ['09:06:50', sariKirmizi(-300)],
    ['09:12:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ finishedAt: '09:12:00', ended: 'arrived' }])
})

test('a trip whose vehicle is in the garage doesn’t keep it from starting', async () => {
  await record.listed('06 BK 1001', '17:28:00')
  await record.fixes('06 BK 1001', [
    ['17:35:40', sariKirmizi(0)],
    ['17:36:00', sariKirmizi(400)],
    ['17:37:00', sariKirmizi(1200)],
    ['17:40:00', yard[0]],
    ['17:43:00', yard[1]],
    ['17:59:40', lacivert(0)],
    ['18:00:00', lacivert(400)],
    ['18:00:40', lacivert(900)],
  ])

  await derive()

  expect(await trip('yellow-red', '17:35')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '17:36:00' }])
  expect(await trip('blue', '18:00')).toMatchObject([{ plate: '06 BK 1001', startedAt: '18:00:00' }])
})

test('a lost trip doesn’t resume when its vehicle has been in the garage since: a stay goes on while unlisted', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:00:00', sariKirmizi(1200)],
    ['09:04:00', yard[0]],
  ])
  await record.unlisted('06 BK 1001', '09:04:10')
  await record.listed('06 BK 1001', '09:10:00')
  await record.fixes('06 BK 1001', [
    ['09:10:00', sariKirmizi(7000)],
    ['09:18:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a start inside a blind spot counts: its leave-event is the vehicle’s first fix after', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [['08:56:00', sariKirmizi(0)]])
  await record.blindSpot('08:56:10', '09:02:00', { '06 BK 1001': sariKirmizi(2000) })
  await record.fixes('06 BK 1001', [['09:14:00', sariKirmizi(-100)]])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '09:02:00', finishedAt: '09:14:00', ended: 'arrived' },
  ])
})

test('a start inside a blind spot counts also when upstream lists the vehicle a few polls after it', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [['08:56:00', sariKirmizi(0)]])
  // The first poll after it lists no vehicle.
  await record.blindSpot('08:56:10', '09:02:00')
  await record.listed('06 BK 1001', '09:02:05')
  await record.fixes('06 BK 1001', [
    ['09:02:05', sariKirmizi(2000)],
    ['09:14:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '09:02:05', finishedAt: '09:14:00', ended: 'arrived' },
  ])
})

test('a vehicle that is listed again away from the first stop, with no blind spot between, starts nothing', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [['08:56:00', sariKirmizi(0)]])
  await record.unlisted('06 BK 1001', '08:56:10')
  await record.listed('06 BK 1001', '09:02:00')
  await record.fixes('06 BK 1001', [['09:02:00', sariKirmizi(2000)]])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
})

test('a departure no vehicle started is blind when a blind spot falls between 8 min before it and its window’s end', async () => {
  // The 09:20 runs from 09:12 to 09:30, and the 10:00 from 09:52.
  await record.blindSpot('09:15:00', '09:18:00')
  await record.blindSpot('09:45:00', '09:52:30')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
  expect(await trip('yellow-red', '09:20')).toEqual([blind])
  expect(await trip('yellow-red', '09:40')).toEqual([blind])
  expect(await trip('yellow-red', '10:00')).toEqual([blind])
  expect(await trip('yellow-red', '10:20')).toEqual([ghostBus])
})

test('a blind spot that is still open, with no row yet, runs from the last successful poll', async () => {
  // The logger hasn't polled since 09:45. The 09:20's window had closed by then, at 09:30.
  await db.sql`insert into last_successful_poll (polled_at) values (${at('09:45:00')})`

  await derive()

  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
  expect(await trip('yellow-red', '09:40')).toEqual([blind])
  expect(await trip('purple', '23:50')).toEqual([blind])

  // It polls again after the day has ended, and its blind spot is in the record.
  await db.sql`update last_successful_poll set polled_at = ${at('+1 06:02:00')}`
  await record.blindSpot('09:45:00', '+1 06:02:00')

  await derive()

  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
  expect(await trip('yellow-red', '09:40')).toEqual([blind])
  expect(await trip('purple', '23:50')).toEqual([blind])
})

test('a successful poll after the day has ended leaves it no open blind spot', async () => {
  await db.sql`insert into last_successful_poll (polled_at) values (${at('+1 06:00:00')})`

  await derive()

  expect(await trip('yellow-red', '09:40')).toEqual([ghostBus])
  expect(await trip('purple', '23:50')).toEqual([ghostBus])
})

test('a trip goes on across a blind spot as it resumes: listed again ahead on its line’s path', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    // By `doguYurtlar`, which the vehicle has left when the blind spot ends.
    ['09:10:00', sariKirmizi(7900)],
  ])
  await record.blindSpot('09:10:10', '09:13:00', { '06 BK 1001': sariKirmizi(9000) })
  await record.fixes('06 BK 1001', [['09:20:00', sariKirmizi(-100)]])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '08:59:00', finishedAt: '09:20:00', ended: 'arrived' },
  ])
})

test('a fix’s time is its poll’s time less its `ago`', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes(
    '06 BK 1001',
    [
      ['08:59:40', sariKirmizi(0)],
      ['09:00:00', sariKirmizi(400)],
      ['09:00:40', sariKirmizi(1200)],
      ['09:20:00', sariKirmizi(-100)],
    ],
    { ago: 1.5 },
  )

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ startedAt: '08:58:30', finishedAt: '09:18:30' }])
})

test('a trip’s line is its departure’s, whatever color and key upstream gave its vehicle', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes(
    '06 BK 1001',
    [
      ['08:58:40', sariKirmizi(0)],
      ['08:59:00', sariKirmizi(400)],
      ['08:59:40', sariKirmizi(1200)],
    ],
    // Mor's color.
    { clr: '#9600CD', key: ' - ODTU A1 Kapisi - purple' },
  )

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ status: 'tracked', plate: '06 BK 1001' }])
})

test('a start whose vehicle is in the garage before it passes the 3rd stop is taken back, and its departure is a ghost bus', async () => {
  // It leaves `a2Metro` inside the 16:40's window, and drives into the garage.
  await record.listed('06 BK 1001', '16:30:00')
  await record.fixes('06 BK 1001', [
    ['16:38:40', sariKirmizi(0)],
    ['16:39:00', sariKirmizi(400)],
    ['16:44:00', yard[0]],
    ['16:47:00', yard[1]],
  ])

  await derive()

  expect(await trip('yellow-red', '16:40')).toEqual([ghostBus])
})

test('a start whose vehicle is first seen past the 3rd stop inside the garage is taken back: it was in the garage before it confirmed', async () => {
  await record.listed('06 BK 1001', '16:30:00')
  await record.fixes('06 BK 1001', [
    ['16:38:40', sariKirmizi(0)],
    ['16:39:00', sariKirmizi(400)],
    // Its tracker is silent, and the next fix is by the path's last stretch: that is past `boteOutbound`.
    ['16:45:30', yardEdge[0]],
    ['16:46:10', yardEdge[1]],
  ])

  await derive()

  expect(await trip('yellow-red', '16:40')).toEqual([ghostBus])
})

test('a start that never confirms, and was never taken back, is declined: its departure is a ghost bus', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    // It stops before `boteOutbound`, which is 990 m along, and stays listed there.
    ['08:59:20', sariKirmizi(800)],
    ['09:30:00', sariKirmizi(800)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
})

test('a start confirms on the first fix past the 3rd stop: none is needed at the stop', async () => {
  await record.listed('06 BK 1001', '16:30:00')
  await record.fixes('06 BK 1001', [
    ['16:38:40', sariKirmizi(0)],
    ['16:39:00', sariKirmizi(400)],
    // `boteOutbound` is 990 m along.
    ['16:40:40', sariKirmizi(900)],
    ['16:41:00', sariKirmizi(1100)],
  ])

  await derive()

  expect(await trip('yellow-red', '16:40')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '16:39:00' }])
})

test('a start confirms up to 25 min after its leave-event, and not after', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['09:24:00', sariKirmizi(1200)],
  ])
  await record.listed('06 BK 1002', '09:12:00')
  await record.fixes('06 BK 1002', [
    ['09:18:40', sariKirmizi(0)],
    ['09:19:00', sariKirmizi(400)],
    ['09:44:20', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toMatchObject([{ status: 'tracked', plate: '06 BK 1001' }])
  expect(await trip('yellow-red', '09:20')).toEqual([ghostBus])
})

test('a departure whose start was taken back can be started by another vehicle', async () => {
  await record.listed('06 BK 1001', '16:30:00')
  await record.fixes('06 BK 1001', [
    ['16:38:40', sariKirmizi(0)],
    ['16:39:00', sariKirmizi(400)],
    ['16:41:00', yard[0]],
    ['16:44:00', yard[1]],
  ])
  // The first vehicle is in the garage at 16:43, 2 min after it drove in.
  await leavesA2Metro('06 BK 1002', '16:42:40')
  await leavesA2Metro('06 BK 1003', '16:43:20')

  await derive()

  expect(await trip('yellow-red', '16:40')).toMatchObject([{ plate: '06 BK 1003', startedAt: '16:43:20' }])
})

/** A vehicle that starts the 09:00 Sarı-Kırmızı at 08:59, whose listing closes 400 m along, before `boteOutbound`. */
async function lostBeforeBoteOutbound(plate: string) {
  await record.listed(plate, '08:52:00')
  await record.fixes(plate, [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
  ])
  await record.unlisted(plate, '08:59:10')
}

test('a start that loses its listing before it confirms, and never resumes, is no trip: its departure is a ghost bus', async () => {
  await lostBeforeBoteOutbound('06 BK 1001')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([ghostBus])
})

test('a start whose listing closed before it confirmed is taken back when its vehicle is listed again at the first stop', async () => {
  await lostBeforeBoteOutbound('06 BK 1001')
  await record.listed('06 BK 1001', '09:01:00')
  await record.fixes('06 BK 1001', [
    ['09:01:00', sariKirmizi(0)],
    ['09:02:00', sariKirmizi(400)],
    ['09:02:40', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '09:02:00' }])
})

test('a start whose listing closed before it confirmed is taken back when its vehicle is in the garage: a stay goes on while unlisted', async () => {
  await record.listed('06 BK 1001', '16:30:00')
  await record.fixes('06 BK 1001', [
    ['16:38:40', sariKirmizi(0)],
    ['16:39:00', sariKirmizi(400)],
    ['16:41:00', yard[0]],
  ])
  await record.unlisted('06 BK 1001', '16:41:10')
  // The first vehicle is in the garage at 16:43, 2 min after it drove in.
  await leavesA2Metro('06 BK 1002', '16:43:20')

  await derive()

  expect(await trip('yellow-red', '16:40')).toMatchObject([{ plate: '06 BK 1002', startedAt: '16:43:20' }])
})

test('a start confirms across a resume, at the first fix past the 3rd stop', async () => {
  await lostBeforeBoteOutbound('06 BK 1001')
  await record.listed('06 BK 1001', '09:05:00')
  await record.fixes('06 BK 1001', [['09:05:00', sariKirmizi(3000)]])
  await record.unlisted('06 BK 1001', '09:05:10')

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '08:59:00' }])
})

test('a start whose vehicle comes back within 200 m of the first stop before it confirms is taken back, and the vehicle can start the departure again', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:57:40', sariKirmizi(0)],
    ['08:58:00', sariKirmizi(400)],
    // 172 m from `a2Metro`.
    ['08:58:40', sariKirmizi(250)],
    ['08:59:00', sariKirmizi(0)],
    ['09:02:00', sariKirmizi(400)],
    ['09:02:40', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '09:02:00' }])
})

test('a vehicle that has only just left the first stop, and is within 150 m of it again, is back too', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:57:40', sariKirmizi(0)],
    // It has left `a2Metro`, and hasn't been over 200 m from it.
    ['08:58:00', sariKirmizi(250)],
    ['08:58:20', sariKirmizi(100)],
    ['09:02:00', sariKirmizi(400)],
    ['09:02:40', sariKirmizi(1200)],
  ])

  await derive()

  expect(await trip('yellow-red', '09:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '09:02:00' }])
})

/**
 * A vehicle first seen at `doguYurtlar`, that leaves it at 17:58 inside the 18:00 Lacivert's window and passes
 * `kkm`, Lacivert's 3rd stop. Kırmızı drives the same road from there, for 3.4 km.
 */
async function leavesDoguYurtlar(plate: string) {
  await record.listed(plate, '17:57:00')
  await record.fixes(plate, [
    ['17:57:40', sariKirmizi(7900)],
    ['17:58:00', sariKirmizi(8300)],
    ['17:59:00', sariKirmizi(8800)],
  ])
}

test('a start whose vehicle then takes another line’s road is rejected, though it had confirmed, and it starts no departure of that line', async () => {
  await leavesDoguYurtlar('06 BK 1001')
  await record.fixes('06 BK 1001', [
    ['18:05:00', sariKirmizi(11300)],
    // Kırmızı's road, 380 m from Lacivert's and Mor's.
    ['18:06:00', sariKirmizi(11700)],
    ['18:08:00', sariKirmizi(-100)],
  ])

  await derive()

  expect(await trip('blue', '18:00')).toEqual([ghostBus])
  expect(await trip('yellow-red', '17:35')).toEqual([ghostBus])
})

test('a departure whose start was rejected can be started by another vehicle', async () => {
  await leavesDoguYurtlar('06 BK 1001')
  await record.fixes('06 BK 1001', [['18:06:00', sariKirmizi(11700)]])
  await record.listed('06 BK 1002', '18:00:00')
  await record.fixes('06 BK 1002', [
    ['18:06:40', lacivert(0)],
    ['18:07:00', lacivert(400)],
    ['18:07:40', lacivert(900)],
  ])

  await derive()

  expect(await trip('blue', '18:00')).toMatchObject([{ plate: '06 BK 1002', startedAt: '18:07:00' }])
})

test('the road a vehicle takes is read at the first fix of its next listing too, though its trip can’t resume there', async () => {
  await leavesDoguYurtlar('06 BK 1001')
  await record.unlisted('06 BK 1001', '17:59:30')
  await record.listed('06 BK 1001', '18:06:00')
  // Kırmızı's road, off Lacivert's path.
  await record.fixes('06 BK 1001', [['18:06:00', sariKirmizi(11700)]])

  await derive()

  expect(await trip('blue', '18:00')).toEqual([ghostBus])
})

test('a fix on one line’s road that is within 150 m of another’s doesn’t decide', async () => {
  await leavesDoguYurtlar('06 BK 1001')
  // Kırmızı's road just after the two part, 100 m from Lacivert's and Mor's.
  await record.fixes('06 BK 1001', [['18:05:00', sariKirmizi(11420)]])

  await derive()

  expect(await trip('blue', '18:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '17:58:00' }])
})

test('the road a line comes to a first stop on isn’t one it drives away on: at `doguYurtlar` Sarı doesn’t count', async () => {
  // Without Mor, whose road Sarı's joins on the way to `doguYurtlar`.
  const files = withTimetable([['yellow-red', '17:35'], ['blue', '18:00']]) // prettier-ignore
  await leavesDoguYurtlar('06 BK 1001')
  // Sarı's road, 270 m from Kırmızı's and from Lacivert's.
  await record.fixes('06 BK 1001', [['18:05:00', sariKirmizi(6500)]])

  await derive({ files })

  expect(await trip('blue', '18:00')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '17:58:00' }])
})

test('the road a vehicle takes is read up to its arrival, and not after', async () => {
  await leavesDoguYurtlar('06 BK 1001')
  await record.fixes('06 BK 1001', [
    // Lacivert's road, which is Mor's too: no fix on it is on one line's road alone.
    ['18:10:00', lacivert(4000)],
    ['18:22:00', lacivert(-100)],
    // It leaves `doguYurtlar` again, outside every window, and takes Kırmızı's road.
    ['18:22:20', lacivert(0)],
    ['18:23:00', sariKirmizi(8300)],
    ['18:26:00', sariKirmizi(11700)],
  ])

  await derive()

  expect(await trip('blue', '18:00')).toEqual([
    { status: 'tracked', plate: '06 BK 1001', startedAt: '17:58:00', finishedAt: '18:22:00', ended: 'arrived' },
  ])
})

/** A vehicle that leaves `a1Kapisi` at 18:21, inside the 18:20 Kahverengi's window, and passes `rektorluk`, its 3rd stop. */
async function leavesA1Kapisi(plate: string) {
  await record.listed(plate, '18:15:00')
  await record.fixes(plate, [
    ['18:20:40', kahverengi(0)],
    ['18:21:00', kahverengi(400)],
    ['18:23:00', kahverengi(1400)],
  ])
}

test('where no line passes a first stop but the ones that start there, the road a vehicle takes isn’t read', async () => {
  // Kahverengi and Mor both start at `a1Kapisi`, and on a weekday no other line passes it.
  await leavesA1Kapisi('06 BK 1001')
  // Mor's road, 410 m from Kahverengi's.
  await record.fixes('06 BK 1001', [['18:25:00', mor(2000)]])

  await derive()

  expect(await trip('brown', '18:20')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '18:21:00' }])
})

test('Gri Sabah and Gri Akşam count as one line: a fix on the road they share is on one line’s road alone', async () => {
  // Both Gri lines pass `a1Kapisi`, and go on to `boteInbound`, 3 km from Kahverengi's road.
  const files = withTimetable([['gray-day', '09:00'], ['brown', '18:20'], ['gray-night', '20:00']]) // prettier-ignore
  await leavesA1Kapisi('06 BK 1001')
  await record.fixes('06 BK 1001', [['18:35:00', griSabah(15740)]])

  await derive({ files })

  expect(await trip('brown', '18:20')).toEqual([ghostBus])
})

test('the first fix on one line’s road alone decides: a later one on another line’s doesn’t reject the start', async () => {
  const files = withTimetable([['gray-day', '09:00'], ['brown', '18:20']]) // prettier-ignore
  await leavesA1Kapisi('06 BK 1001')
  await record.fixes('06 BK 1001', [
    // Kahverengi's road, 250 m from Gri's.
    ['18:28:00', kahverengi(3000)],
    ['18:40:00', griSabah(15740)],
  ])

  await derive({ files })

  expect(await trip('brown', '18:20')).toEqual([{ ...lost, plate: '06 BK 1001', startedAt: '18:21:00' }])
})

/** How many trips each service day has, in the order of the days. */
const tripsByDay = async () =>
  (await db.sql`select service_day::text as day, count(*)::int as trips from trips group by 1 order by 1`).map(
    ({ day, trips }) => [day, trips],
  )

test('it derives every service day from the first to the last, each with one trip for each of its departures', async () => {
  // A Friday and a Saturday.
  await derive({ from: '2026-03-13', to: '2026-03-14' })

  expect(await tripsByDay()).toEqual([
    ['2026-03-13', 44],
    ['2026-03-14', 16],
  ])
  expect(await db.sql`select count(*)::int as lines from (select distinct line from trips) as lines`).toEqual([
    { lines: 6 },
  ])
})

test('a departure after midnight is of the service day before, and so is the trip that starts then', async () => {
  await record.listed('06 BK 1001', '+1 00:22:00')
  await record.fixes('06 BK 1001', [
    ['+1 00:30:40', mor(0)],
    ['+1 00:31:00', mor(400)],
    // Past `rektorluk`, Mor's 3rd stop.
    ['+1 00:32:40', mor(1400)],
  ])

  await derive()

  expect(
    await db.sql`
      select service_day::text as day, plate from trips
      where line = 'purple' and departure = ${at('+1 00:30:00')}`,
  ).toEqual([{ day: tuesday, plate: '06 BK 1001' }])
})

test('a day with no timetable gets no trips', async () => {
  // The 19th is a holiday.
  await record.listed('06 BK 1001', '2026-03-19 08:52:00')
  await record.fixes('06 BK 1001', [
    ['2026-03-19 08:58:40', sariKirmizi(0)],
    ['2026-03-19 08:59:00', sariKirmizi(400)],
  ])

  await derive({ from: '2026-03-18', to: '2026-03-19' })

  expect(await tripsByDay()).toEqual([['2026-03-18', 44]])
})

/** A trip the table holds from a run before. */
const stored = (day: string, line: string, departure: string) =>
  db.sql`
    insert into trips (service_day, line, departure, status)
    values (${day}, ${line}, ${at(`${day} ${departure}`)}, 'ghost_bus')`

test('it replaces the trips of the days it derives, and leaves every other day’s', async () => {
  // No line departs at 03:33.
  await stored('2026-03-09', 'yellow-red', '03:33:00')
  await stored(tuesday, 'yellow-red', '03:33:00')
  await stored(tuesday, 'yellow-red', '09:00:00')
  await stored('2026-03-11', 'yellow-red', '03:33:00')

  await derive()

  expect(await tripsByDay()).toEqual([
    ['2026-03-09', 1],
    [tuesday, 44],
    ['2026-03-11', 1],
  ])
})

/** The files as committed, with no timetable on any day. */
const noTimetable: Data = {
  ...data,
  serviceDay: (date) => ({
    date,
    dayType: 'weekday',
    noTimetable: { kind: 'holiday', name: 'Bayram' },
    departures: [],
  }),
}

test('a day that has lost its timetable since loses its trips', async () => {
  await derive()

  await derive({ files: noTimetable })

  expect(await tripsByDay()).toEqual([])
})

test('a run that fails writes nothing', async () => {
  await stored(tuesday, 'yellow-red', '03:33:00')
  const files: Data = {
    ...data,
    serviceDay(date) {
      if (date === '2026-03-11') throw new Error('no timetable can be read')
      return data.serviceDay(date)
    },
  }

  await expect(derive({ to: '2026-03-11', files })).rejects.toThrow('no timetable can be read')

  expect(await tripsByDay()).toEqual([[tuesday, 1]])
})

test('it writes nothing to the record', async () => {
  await leavesA2Metro('06 BK 1001', '08:59:00')
  await record.blindSpot('09:15:00', '09:18:00')
  const rows = async () => ({
    observations: await db.sql`select * from observations order by id`,
    listings: await db.sql`select * from listings order by id`,
    blindSpots: await db.sql`select * from blind_spots order by id`,
  })
  const before = await rows()

  await derive()

  expect(await rows()).toEqual(before)
})

test('it won’t derive a service day that hasn’t ended', async () => {
  const run = (now: string) =>
    deriveTrips({ data, databaseUrl: db.url, from: '2026-03-09', to: tuesday, now: DateTime.fromJSDate(at(now)) })

  await expect(run('+1 05:59:59')).rejects.toThrow("2026-03-10 hasn't ended")
  expect(await tripsByDay()).toEqual([])

  await run('+1 06:00:00')
  expect(await tripsByDay()).toEqual([
    ['2026-03-09', 44],
    [tuesday, 44],
  ])
})

test('it names a day that isn’t a service day, and a range that ends before it starts', async () => {
  await expect(derive({ from: '2026-03-10', to: '10 March' })).rejects.toThrow(
    '"10 March" is not a service day: expected a date as YYYY-MM-DD',
  )
  await expect(derive({ from: '2026-03-10', to: '2026-03-09' })).rejects.toThrow(
    'the first service day, 2026-03-10, is after the last, 2026-03-09',
  )
})

/** How long a test that runs the command may take, in ms: a start takes over a second while every test runs. */
const commandTimeout = 30_000

/** Runs `pnpm derive` at the repo root, as the user does, with the test database in the environment. */
function runCommand(
  days: string[],
  changes: NodeJS.ProcessEnv = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, DATABASE_URL: db.url, ...changes }
  return new Promise((resolve) => {
    const cwd = join(import.meta.dirname, '../../../..')
    execFile('pnpm', ['--silent', 'derive', ...days], { cwd, env }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    })
  })
}

test('pnpm derive prints, for each line, how its departures came out', async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:00', sariKirmizi(400)],
    ['08:59:40', sariKirmizi(1200)],
    ['09:18:00', sariKirmizi(-100)],
    ['09:19:00', sariKirmizi(400)],
    ['09:19:40', sariKirmizi(1200)],
  ])
  await record.unlisted('06 BK 1001', '09:25:00')
  await record.blindSpot('17:50:00', '18:22:00')

  const { code, stdout, stderr } = await runCommand(['2026-03-10', '2026-03-14'])

  expect(stderr).toBe('')
  expect(stdout).toBe(
    [
      '2026-03-10..2026-03-14: 5 service days with a timetable, 0 with none.',
      '                   departures  tracked  arrived  lost  ghost bus  blind',
      'Sarı-Kırmızı Ring         104        2        1     1        102      0',
      'Kahverengi Ring            24        0        0     0         23      1',
      'Lacivert Ring              20        0        0     0         19      1',
      'Mor Ring                   28        0        0     0         28      0',
      'Gri Ring Sabah             11        0        0     0         11      0',
      'Gri Ring Akşam              5        0        0     0          5      0',
      'all                       192        2        1     1        188      2',
      '',
    ].join('\n'),
  )
  expect(code).toBe(0)
  expect(await tripsByDay()).toHaveLength(5)
}, commandTimeout)

test('pnpm derive with one day derives that day, and says how many days have no timetable', async () => {
  const { stdout } = await runCommand(['2026-03-19'])

  expect(stdout).toBe('2026-03-19..2026-03-19: 0 service days with a timetable, 1 with none.\nNo departures.\n')
}, commandTimeout)

test('pnpm derive with no day, or with something that isn’t one, says how it is run and exits with 1', async () => {
  const none = await runCommand([])

  expect(none.stdout).toBe('')
  expect(none.stderr).toContain('Error: run it as: pnpm derive <first service day> [<last service day>]')
  expect(none.code).toBe(1)

  const wrong = await runCommand(['yesterday'])

  expect(wrong.stderr).toContain('Error: "yesterday" is not a service day: expected a date as YYYY-MM-DD')
  expect(wrong.code).toBe(1)
}, commandTimeout)

test('with the database’s address not set, the command says so and exits with 1', async () => {
  // Set to nothing, so that `.env` doesn't give it.
  const { code, stdout, stderr } = await runCommand(['2026-03-10'], { DATABASE_URL: '' })

  expect(stdout).toBe('')
  expect(stderr).toContain('Error: DATABASE_URL is not set')
  expect(code).toBe(1)
}, commandTimeout)
