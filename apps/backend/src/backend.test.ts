import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import type { LiveResponse, LiveTrackedDeparture, LiveUnstartedDeparture } from '@ring/types'
import { DateTime } from 'luxon'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { createBackend } from './backend.ts'
import type { Backend } from './backend.ts'
import { loadData, ServiceTime } from './data/load.ts'
import type { Data } from './data/load.ts'
import { nightlyRun } from './nightly-run/nightly-run.ts'
import { horizonOf, rangeOf } from './predictor/range.ts'
import { replay } from './predictor/replay.ts'
import type { Replayed } from './predictor/replay.ts'

// The files as committed.
const data = loadData()

let db: TestDatabase
let backends: Backend[] = []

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

afterEach(async () => {
  await Promise.all(backends.map((backend) => backend.close()))
  backends = []
})

/**
 * A time of Thursday 8 October, from its HH:MM:SS: one from 06:00 on is of the service day most tests are on,
 * and an earlier one of the service day before. `+1 HH:MM:SS` is that time of 9 October, and
 * `2026-10-10 HH:MM:SS` that time of the date it names.
 */
const at = (clock: string) => new Date(written(clock))

/** That time as the response writes a time. */
const written = (clock: string) => {
  if (clock.startsWith('+1 ')) return `2026-10-09T${clock.slice(3)}+03:00`
  const [time, date = '2026-10-08'] = clock.split(' ').reverse()
  return `${date}T${time}+03:00`
}

/** Where a fix is. */
type LatLng = [lat: number, lng: number]

/** By the A1 gate: inside the campus polygon and outside the garage. */
const a1Gate: LatLng = [39.907168, 32.784343]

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
   * A vehicle's new fix, in the poll at `clock`. `ago` is in minutes, as upstream gives it, and `sp` its speed,
   * in whole km/h: none unless it is given.
   */
  async fix(plate: string, clock: string, [lat, lng]: LatLng, ago = 0, sp: number | null = null) {
    await db.sql`
      insert into observations (timestamp, plate, lat, lng, ago, sp)
      values (${at(clock)}, ${plate}, ${lat}, ${lng}, ${ago}, ${sp})`
  },
  /**
   * The first successful poll after a blind spot, as the logger writes it: the blind spot's row, the open
   * listings closed at its start, and a new listing with a fix for each vehicle upstream lists then.
   */
  async blindSpot(startedAt: string, endedAt: string, listedAfter: { [plate: string]: LatLng }) {
    await db.sql`
      insert into blind_spots (started_at, ended_at, why)
      values (${at(startedAt)}, ${at(endedAt)}, 'upstream')`
    await db.sql`update listings set unlisted_at = ${at(startedAt)} where unlisted_at is null`
    for (const [plate, place] of Object.entries(listedAfter)) {
      await record.listed(plate, endedAt)
      await record.fix(plate, endedAt, place)
    }
    await record.polled(endedAt)
  },
  /** The time of the last successful poll. */
  async polled(clock: string) {
    await db.sql`
      insert into last_successful_poll (polled_at) values (${at(clock)})
      on conflict (only_row) do update set polled_at = excluded.polled_at`
  },
}

const pageOrigin = 'https://ringnerede.com'

/**
 * A backend reading the test database, or the Postgres at `databaseUrl`. Its clock is set by hand, and so
 * are each read of the record and each refresh of the response. `files` is what it has of `data/`: the files
 * as committed, unless a test makes up a timetable.
 */
function backendByHand(databaseUrl = db.url, files = data) {
  let time: Date
  const backend = createBackend({ data: files, databaseUrl, now: () => time, readWithin: 300 })
  backends.push(backend)

  /** One read of the record at `clock`. */
  const read = (clock: string) => {
    time = at(clock)
    return backend.read()
  }
  /** What the backend answers at `clock` to a page asking for `path` with these headers. */
  const ask = (clock: string, path = '/live', headers: { [name: string]: string } = {}) => {
    time = at(clock)
    return backend.app.request(path, { headers: { Origin: pageOrigin, ...headers } })
  }
  async function live(clock: string): Promise<LiveResponse> {
    await read(clock)
    backend.refresh()
    const response = await ask(clock)
    expect(response.status).toBe(200)
    return (await response.json()) as LiveResponse
  }
  return {
    read,
    /** The once-a-second refresh of the response, at `clock`. */
    refresh(clock: string) {
      time = at(clock)
      backend.refresh()
    },
    ask,
    /** What a page gets at `clock`, after a refresh then and no read of the record: the response and its ETag. */
    async served(clock: string) {
      time = at(clock)
      backend.refresh()
      const answer = await ask(clock)
      return { etag: answer.headers.get('ETag'), ...((await answer.json()) as LiveResponse) }
    },
    /** Moves the clock to `clock`, with nothing asked of the backend. */
    setClock(clock: string) {
      time = at(clock)
    },
    /** The live response at `clock`, after a read of the record then. The last successful poll is then. */
    async live(clock: string) {
      await record.polled(clock)
      return live(clock)
    },
    /** The same, with no successful poll since the last one the test wrote. */
    liveWhileQuiet: live,
  }
}

/** A response without its departures and lines: what it says of the vehicles and of upstream. */
const withoutDepartures = ({ departures, lines, ...rest }: LiveResponse) => rest

test('a vehicle upstream lists is shown: its plate, where its latest fix is and when it was listed', async () => {
  // No departure is due within 9 min of 08:50, so its listing assigns it none: it is an unmatched vehicle.
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '08:50:00', a1Gate)
  const backend = backendByHand()

  expect(withoutDepartures(await backend.live('08:50:01'))).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: '2026-10-08T08:50:00+03:00' }],
  })
})

test("a time is written to the whole second, with Turkey's offset from UTC", async () => {
  await db.sql`insert into listings (plate, listed_at) values ('06 DF 8064', '2026-10-08T06:30:15.750Z')`
  await record.fix('06 DF 8064', '09:30:16', a1Gate)
  const backend = backendByHand()

  const { vehicles } = await backend.live('09:30:17')

  expect(vehicles).toEqual([expect.objectContaining({ listedAt: '2026-10-08T09:30:15+03:00' })])
})

test('a vehicle that moves is shown where its latest fix is', async () => {
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')

  await record.fix('06 DF 8064', '09:00:07', [39.9062, 32.7836])
  await record.fix('06 DF 8064', '09:00:13', [39.9051, 32.7829])

  expect((await backend.live('09:00:14')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('08:50:00') },
  ])
})

test('a vehicle upstream no longer lists is not shown', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')

  await record.unlisted('06 DF 8064', '09:00:30')

  expect((await backend.live('09:00:41')).vehicles).toEqual([])
})

test('a vehicle listed again after upstream dropped it is shown with the time its new listing opened', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')

  // Both rows are written between two reads.
  await record.unlisted('06 DF 8064', '09:00:30')
  await record.listed('06 DF 8064', '09:21:00')
  await record.fix('06 DF 8064', '09:21:00', a1Gate, 0.2)

  expect((await backend.live('09:21:01')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:21:00') },
  ])
})

/** Outside the campus polygon: on the road to the city, north of the A1 gate. */
const outsideCampus: LatLng = [39.9125, 32.7862]

test('an unmatched vehicle is shown only while its latest fix is inside the campus polygon', async () => {
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')

  await record.fix('06 DF 8064', '09:00:30', outsideCampus)
  expect((await backend.live('09:00:31')).vehicles).toEqual([])

  await record.fix('06 DF 8064', '09:05:00', a1Gate)
  expect((await backend.live('09:05:01')).vehicles).toHaveLength(1)
})

/** Inside the garage polygon. */
const inGarage: LatLng = [39.9052, 32.7707]

test('a vehicle is in the garage, and not shown, once its stay inside the garage polygon is 2 min long', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.fix('06 DF 8064', '09:10:00', inGarage)
  const backend = backendByHand()

  expect((await backend.live('09:10:01')).vehicles).toMatchObject([{ lat: 39.9052, lng: 32.7707 }])
  expect((await backend.live('09:11:59')).vehicles).toHaveLength(1)
  expect((await backend.live('09:12:00')).vehicles).toEqual([])

  // It moves inside the garage, and then drives out.
  await record.fix('06 DF 8064', '09:20:00', [39.9049, 32.771])
  expect((await backend.live('09:20:01')).vehicles).toEqual([])
  await record.fix('06 DF 8064', '09:30:00', a1Gate)
  expect((await backend.live('09:30:01')).vehicles).toHaveLength(1)
})

test("a stay in the garage is counted from its first fix's own time: its poll's, minus how old the fix was", async () => {
  await record.listed('06 DF 8064', '09:00:00')
  // A fix 1.5 min old when it was polled: the vehicle was there at 09:08:30.
  await record.fix('06 DF 8064', '09:10:00', inGarage, 1.5)
  const backend = backendByHand()

  expect((await backend.live('09:10:29')).vehicles).toHaveLength(1)
  expect((await backend.live('09:10:30')).vehicles).toEqual([])
})

test('a vehicle that drives out of the garage polygon within 2 min was never in the garage', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:10:00', inGarage)
  await record.fix('06 DF 8064', '09:11:00', a1Gate)
  const backend = backendByHand()

  expect((await backend.live('09:12:30')).vehicles).toHaveLength(1)

  // Its next stay starts anew.
  await record.fix('06 DF 8064', '09:13:00', inGarage)
  expect((await backend.live('09:14:59')).vehicles).toHaveLength(1)
  expect((await backend.live('09:15:00')).vehicles).toEqual([])
})

test('a vehicle listed again while it stays in the garage is in the garage from its first fix there', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:10:00', inGarage)
  await record.unlisted('06 DF 8064', '09:10:30')
  await record.listed('06 DF 8064', '09:41:00')
  await record.fix('06 DF 8064', '09:41:00', inGarage)
  const backend = backendByHand()

  expect((await backend.live('09:41:01')).vehicles).toEqual([])
})

test("a vehicle `vehicles.json` doesn't have is shown as any other", async () => {
  expect(data.vehicles.map((vehicle) => vehicle.plate)).not.toContain('06 XX 0000')
  await record.listed('06 XX 0000', '09:00:00')
  await record.fix('06 XX 0000', '09:00:00', a1Gate)
  await record.listed('06 DF 8064', '09:00:05')
  await record.fix('06 DF 8064', '09:00:05', a1Gate)
  const backend = backendByHand()

  expect((await backend.live('09:00:06')).vehicles.map((vehicle) => vehicle.plate)).toEqual([
    '06 DF 8064',
    '06 XX 0000',
  ])
})

test("once the last successful poll is 35 s old no vehicle is shown, and the response says that upstream can't be reached", async () => {
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.polled('09:00:05')
  const backend = backendByHand()

  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:39'))).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('08:50:00') }],
  })
  // The logger has written nothing: the listing's row is still open.
  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:40'))).toEqual({
    vehicles: [],
    upstreamUnreachable: true,
  })
})

test("with no successful poll in the record at all, the response says that upstream can't be reached", async () => {
  const backend = backendByHand()

  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:00'))).toEqual({
    vehicles: [],
    upstreamUnreachable: true,
  })
})

test('after a blind spot, the vehicles upstream still lists are shown again, listed from its end', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.listed('06 DF 8063', '09:00:00')
  await record.fix('06 DF 8063', '09:00:00', a1Gate)
  await record.polled('09:00:05')
  const backend = backendByHand()
  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:40'))).toEqual({
    vehicles: [],
    upstreamUnreachable: true,
  })

  await record.blindSpot('09:00:05', '09:00:45', { '06 DF 8064': [39.9051, 32.7829] })

  // It is still waiting for the departure its listing before assigned it.
  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:46'))).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('09:00:45'), at: 'elsewhere' }],
  })
})

test("a row from before today's 06:00 is skipped, and a listing already open at 06:00 is read", async () => {
  // A listing that closed before 06:00, with its fix.
  await record.listed('06 DF 8063', '05:30:00')
  await record.fix('06 DF 8063', '05:30:00', a1Gate)
  await record.unlisted('06 DF 8063', '05:40:00')
  // A listing open through 06:00. Its fix from before 06:00 isn't today's.
  await record.listed('06 DF 8064', '05:50:00')
  await record.fix('06 DF 8064', '05:50:00', a1Gate)
  const backend = backendByHand()

  expect((await backend.live('06:10:00')).vehicles).toEqual([])

  await record.fix('06 DF 8064', '06:10:30', [39.9051, 32.7829])
  expect((await backend.live('06:10:31')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('05:50:00') },
  ])
})

test('at 06:00 the service day rolls over, and today starts empty', async () => {
  await record.listed('06 DF 8064', '23:50:00')
  await record.fix('06 DF 8064', '23:50:00', a1Gate)
  const backend = backendByHand()
  expect((await backend.live('+1 05:59:59')).vehicles).toHaveLength(1)

  expect((await backend.live('+1 06:00:00')).vehicles).toEqual([])

  // Its listing is still open, so its first fix of the new day shows it.
  await record.fix('06 DF 8064', '+1 06:00:20', a1Gate)
  expect((await backend.live('+1 06:00:21')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('23:50:00') },
  ])
})

test('a fix polled before 06:00 and read after it is skipped', async () => {
  await record.listed('06 DF 8064', '23:50:00')
  await record.fix('06 DF 8064', '23:50:00', a1Gate)
  const backend = backendByHand()
  await backend.live('+1 05:59:58')

  await record.fix('06 DF 8064', '+1 05:59:59', [39.9051, 32.7829])

  expect((await backend.live('+1 06:00:01')).vehicles).toEqual([])
})

test('a fix polled after 06:00 is of the new day, also when its read was asked for before 06:00', async () => {
  await record.listed('06 DF 8064', '23:50:00')
  await record.fix('06 DF 8064', '23:50:00', a1Gate)
  const backend = backendByHand()
  await backend.live('+1 05:59:58')

  await record.fix('06 DF 8064', '+1 06:00:00', [39.9051, 32.7829])
  await record.polled('+1 06:00:00')
  // Postgres answers this read once 06:00 has passed.
  const asked = backend.read('+1 05:59:59')
  backend.setClock('+1 06:00:01')
  await asked

  expect((await backend.liveWhileQuiet('+1 06:00:01')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('23:50:00') },
  ])
})

test("a stay in the garage doesn't carry over 06:00: the vehicle's first fix of the new day starts one", async () => {
  await record.listed('06 DF 8064', '23:50:00')
  await record.fix('06 DF 8064', '23:50:00', inGarage)
  const backend = backendByHand()
  expect((await backend.live('+1 05:59:59')).vehicles).toEqual([])

  await record.fix('06 DF 8064', '+1 06:30:00', inGarage)

  expect((await backend.live('+1 06:31:59')).vehicles).toHaveLength(1)
  expect((await backend.live('+1 06:32:00')).vehicles).toEqual([])
})

test('a backend started mid-day serves the same response as one that ran all day', async () => {
  const allDay = backendByHand()
  // Listed since before 06:00, and driving on after it.
  await record.listed('06 DF 8063', '05:50:00')
  await record.fix('06 DF 8063', '05:50:00', a1Gate)
  await allDay.live('05:55:00')
  await record.fix('06 DF 8063', '06:30:00', [39.9062, 32.7836])
  await allDay.live('06:30:01')
  // Into the garage, and still there.
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await allDay.live('09:00:01')
  await record.fix('06 DF 8064', '09:10:00', inGarage)
  await allDay.live('09:10:01')
  // Out of the campus.
  await record.listed('06 GE 5351', '09:20:00')
  await record.fix('06 GE 5351', '09:20:00', a1Gate)
  await allDay.live('09:20:01')
  await record.fix('06 GE 5351', '09:25:00', outsideCampus)
  // Dropped by upstream, and listed again.
  await record.listed('06 XX 0000', '09:30:00')
  await record.fix('06 XX 0000', '09:30:00', a1Gate)
  await allDay.live('09:30:01')
  await record.unlisted('06 XX 0000', '09:31:00')
  await allDay.live('09:31:11')
  await record.listed('06 XX 0000', '09:50:00')
  await record.fix('06 XX 0000', '09:50:00', [39.9051, 32.7829])
  await allDay.live('09:50:01')
  // A blind spot, which upstream lists three of them after.
  await allDay.liveWhileQuiet('10:00:20')
  await record.blindSpot('09:50:01', '10:00:40', {
    '06 DF 8063': [39.9062, 32.7836],
    '06 DF 8064': inGarage,
    '06 XX 0000': a1Gate,
  })
  await allDay.live('10:00:41')

  const restarted = backendByHand()

  const served = await restarted.live('10:05:00')
  expect(withoutDepartures(served)).toEqual({
    vehicles: [
      { plate: '06 DF 8063', lat: 39.9062, lng: 32.7836, listedAt: written('10:00:40') },
      { plate: '06 XX 0000', lat: 39.907168, lng: 32.784343, listedAt: written('10:00:40') },
    ],
  })
  expect(await allDay.live('10:05:00')).toEqual(served)
  // The same bytes.
  const etagOf = async (backend: typeof allDay) => (await backend.ask('10:05:00')).headers.get('ETag')
  expect(await etagOf(restarted)).toBe(await etagOf(allDay))
})

test('a rebuild takes the record in time order, also a row written later than it happened', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '10:00:00', a1Gate)
  // An import adds the rows of today from before the logger's first, after the logger's.
  await record.fix('06 DF 8064', '09:30:00', [39.9051, 32.7829])
  const backend = backendByHand()

  expect((await backend.live('10:00:01')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') },
  ])
})

test('the backend never writes to the record', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.blindSpot('09:00:05', '09:00:40', { '06 DF 8064': a1Gate })
  const rows = async () => [
    await db.sql`select * from observations order by id`,
    await db.sql`select * from listings order by id`,
    await db.sql`select * from blind_spots order by id`,
    await db.sql`select * from last_successful_poll`,
  ]
  const written = await rows()
  const backend = backendByHand()

  await backend.liveWhileQuiet('09:00:41')
  await backend.liveWhileQuiet('09:01:00')

  expect(await rows()).toEqual(written)
})

test("until today is rebuilt the backend answers \"not ready\", and `/health` isn't healthy", async () => {
  const backend = backendByHand()

  for (const path of ['/live', '/network', '/health']) {
    const early = await backend.ask('09:00:00', path)
    expect(early.status).toBe(503)
    expect(await early.text()).toBe('not ready')
  }

  await backend.read('09:00:01')

  for (const path of ['/live', '/network', '/health']) {
    expect((await backend.ask('09:00:01', path)).status).toBe(200)
  }
})

test("a backend that can't read the record stays not ready", async () => {
  // Nothing listens there.
  const backend = backendByHand('postgres://postgres@127.0.0.1:1/ring')

  expect(await backend.read('09:00:01')).toMatchObject({ successful: false })

  expect((await backend.ask('09:00:01')).status).toBe(503)
  expect((await backend.ask('09:00:01', '/health')).status).toBe(503)
})

/** A backend that serves one listed vehicle, an unmatched one, read at 09:00:01. */
async function backendWithOneVehicle() {
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')
  return backend
}

test('an unchanged answer comes back with no body, to an ETag sent back with or without its W/', async () => {
  const backend = await backendWithOneVehicle()
  const etag = (await backend.ask('09:00:01')).headers.get('ETag')!
  expect(etag).toMatch(/^W\/"[^"]+"$/)

  for (const sent of [etag, etag.slice(2), `"another", ${etag}`]) {
    const unchanged = await backend.ask('09:00:04', '/live', { 'If-None-Match': sent })
    expect(unchanged.status).toBe(304)
    expect(await unchanged.text()).toBe('')
    expect(unchanged.headers.get('ETag')).toBe(etag)
  }
})

test('a changed answer comes back whole, with a new ETag', async () => {
  const backend = await backendWithOneVehicle()
  const etag = (await backend.ask('09:00:01')).headers.get('ETag')!

  await record.fix('06 DF 8064', '09:00:07', [39.9051, 32.7829])
  await backend.live('09:00:08')

  const changed = await backend.ask('09:00:10', '/live', { 'If-None-Match': etag })
  expect(changed.status).toBe(200)
  expect(changed.headers.get('ETag')).not.toBe(etag)
  expect(((await changed.json()) as LiveResponse).vehicles).toMatchObject([{ lat: 39.9051, lng: 32.7829 }])
})

test("every answer carries the backend's time in the Date header, an unchanged one too", async () => {
  const backend = await backendWithOneVehicle()

  const whole = await backend.ask('09:00:04')
  expect(whole.headers.get('Date')).toBe('Thu, 08 Oct 2026 06:00:04 GMT')

  const unchanged = await backend.ask('09:00:07', '/live', { 'If-None-Match': whole.headers.get('ETag')! })
  expect(unchanged.status).toBe(304)
  expect(unchanged.headers.get('Date')).toBe('Thu, 08 Oct 2026 06:00:07 GMT')
})

test('the page at https://ringnerede.com may read the live response and its Date, an unchanged one too', async () => {
  const backend = await backendWithOneVehicle()

  const whole = await backend.ask('09:00:04')
  const unchanged = await backend.ask('09:00:07', '/live', { 'If-None-Match': whole.headers.get('ETag')! })
  for (const answer of [whole, unchanged]) {
    expect(answer.headers.get('Access-Control-Allow-Origin')).toBe('https://ringnerede.com')
    expect(answer.headers.get('Access-Control-Expose-Headers')).toBe('Date')
  }

  const elsewhere = await backend.ask('09:00:07', '/live', { Origin: 'https://example.com' })
  expect(elsewhere.headers.get('Access-Control-Allow-Origin')).toBeNull()
})

test('the live response is sent compressed to a browser that takes it so, and plain to one that does not', async () => {
  const backend = await backendWithOneVehicle()
  const expected = {
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('08:50:00') }],
  }

  const compressed = await backend.ask('09:00:04', '/live', { 'Accept-Encoding': 'gzip, deflate, br' })
  expect(compressed.headers.get('Content-Encoding')).toBe('gzip')
  expect(JSON.parse(gunzipSync(Buffer.from(await compressed.arrayBuffer())).toString())).toMatchObject(expected)

  const plain = await backend.ask('09:00:04')
  expect(plain.headers.get('Content-Encoding')).toBeNull()
  expect(await plain.json()).toMatchObject(expected)
})

test('what a read brought is served from the next refresh on, and a refresh with nothing new keeps the copy', async () => {
  const backend = await backendWithOneVehicle()
  const etag = (await backend.ask('09:00:01')).headers.get('ETag')!
  const unchanged = async (clock: string) =>
    (await backend.ask(clock, '/live', { 'If-None-Match': etag })).status === 304

  backend.refresh('09:00:02')
  expect(await unchanged('09:00:02')).toBe(true)

  await record.fix('06 DF 8064', '09:00:07', [39.9051, 32.7829])
  await backend.read('09:00:07')
  expect(await unchanged('09:00:07')).toBe(true)

  backend.refresh('09:00:08')
  expect(await unchanged('09:00:08')).toBe(false)
})

test('the clock alone changes the response: 2 min into a stay in the garage, and at 06:00', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:10:00', inGarage)
  await record.listed('06 DF 8063', '09:00:00')
  await record.fix('06 DF 8063', '09:10:00', a1Gate)
  const backend = backendByHand()
  expect((await backend.live('09:10:01')).vehicles).toHaveLength(2)
  const shown = async (clock: string) => {
    backend.refresh(clock)
    const { vehicles } = (await (await backend.ask(clock)).json()) as LiveResponse
    return vehicles.map((vehicle) => vehicle.plate)
  }

  expect(await shown('09:11:59')).toEqual(['06 DF 8063', '06 DF 8064'])
  expect(await shown('09:12:00')).toEqual(['06 DF 8063'])
  expect(await shown('+1 05:59:59')).toEqual(['06 DF 8063'])
  expect(await shown('+1 06:00:00')).toEqual([])
})

/**
 * Makes Postgres refuse the backend, as one that has stopped does, until `back` is called or the test is
 * over. The test's own connection stays.
 */
async function stopPostgres() {
  const [{ name }] = await db.sql<{ name: string }[]>`select current_database() as name`
  // A database can't be closed to connections from inside it.
  const server = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} })
  const back = () => server.unsafe(`alter database ${name} allow_connections true`)
  onTestFinished(async () => {
    await back()
    await server.end()
  })
  await server.unsafe(`alter database ${name} allow_connections false`)
  await db.sql`
    select pg_terminate_backend(pid) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`
  return { back }
}

test("while Postgres is stopped the backend answers from memory, and says that upstream can't be reached once the last poll it knows of is 35 s old", async () => {
  const backend = await backendWithOneVehicle()
  const oneVehicle = {
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('08:50:00') }],
  }
  const live = async (clock: string) => {
    backend.refresh(clock)
    return withoutDepartures((await (await backend.ask(clock)).json()) as LiveResponse)
  }
  const postgres = await stopPostgres()

  expect(await backend.read('09:00:04')).toMatchObject({ successful: false })
  expect(await live('09:00:04')).toEqual(oneVehicle)
  expect(await backend.read('09:00:36')).toMatchObject({ successful: false })
  expect(await live('09:00:36')).toEqual({ vehicles: [], upstreamUnreachable: true })
  expect((await backend.ask('09:00:36', '/health')).status).toBe(200)

  // It connects again by itself, a second after it was refused.
  await postgres.back()
  const readAgain = async () => expect(await backend.read('09:00:40')).toMatchObject({ successful: true })
  await vi.waitFor(readAgain, 3000)
  expect(withoutDepartures(await backend.live('09:00:41'))).toEqual(oneVehicle)
})

test('the response holds each departure of the service day, in the order they depart: its line, departure time and state', async () => {
  const backend = backendByHand()

  const { departures } = await backend.live('08:00:00')

  expect(departures).toHaveLength(44)
  expect(departures.slice(0, 2)).toEqual([
    { line: 'yellow-red', time: '2026-10-08T09:00:00+03:00', state: 'notDeparted' },
    { line: 'yellow-red', time: '2026-10-08T09:20:00+03:00', state: 'notDeparted' },
  ])
  expect(departures.slice(25, 28)).toEqual([
    { line: 'yellow-red', time: '2026-10-08T17:35:00+03:00', state: 'notDeparted' },
    { line: 'blue', time: '2026-10-08T18:00:00+03:00', state: 'notDeparted' },
    { line: 'brown', time: '2026-10-08T18:20:00+03:00', state: 'notDeparted' },
  ])
  // The service day runs to 06:00: its last departure is after midnight.
  expect(departures.slice(-2)).toEqual([
    { line: 'purple', time: '2026-10-08T23:50:00+03:00', state: 'notDeparted' },
    { line: 'purple', time: '2026-10-09T00:30:00+03:00', state: 'notDeparted' },
  ])
})

test('a departure is not departed until its departure time and a ghost bus from then, and when its window closes it is finished and leaves the response', async () => {
  const backend = backendByHand()
  const first = async (clock: string) => (await backend.live(clock)).departures[0]

  expect(await first('08:59:59')).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'notDeparted' })
  expect(await first('09:00:00')).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
  // Sarı-Kırmızı departs every 20 min, so its windows stay open for 10.
  expect(await first('09:09:59')).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
  expect(await first('09:10:00')).toEqual({ line: 'yellow-red', time: written('09:20:00'), state: 'notDeparted' })

  // Two lines depart at 19:00. Kahverengi's windows stay open for 10 min and Lacivert's for 15.
  const ghostBuses = async (clock: string) =>
    (await backend.live(clock)).departures.filter(({ state }) => state === 'ghostBus').map(({ line }) => line)
  expect(await ghostBuses('19:09:59')).toEqual(['brown', 'blue'])
  expect(await ghostBuses('19:10:00')).toEqual(['blue'])
  expect(await ghostBuses('19:15:00')).toEqual([])

  // Mor's last departure is after midnight, and its windows stay open for 20 min.
  expect((await backend.live('+1 00:49:59')).departures).toEqual([
    { line: 'purple', time: written('+1 00:30:00'), state: 'ghostBus' },
  ])
  expect((await backend.live('+1 00:50:00')).departures).toEqual([])
})

test("the clock alone changes the response: at a departure time, when a window closes, and at 06:00 to the new service day's departures", async () => {
  const backend = backendByHand()
  await backend.live('08:59:00')
  const { served } = backend

  const notDeparted = await served('08:59:59')
  const ghostBus = await served('09:00:00')
  expect(ghostBus.etag).not.toBe(notDeparted.etag)
  // The response holds no value that depends on the clock, so it stays the same bytes in between.
  expect((await served('09:09:59')).etag).toBe(ghostBus.etag)
  const finished = await served('09:10:00')
  expect(finished.etag).not.toBe(ghostBus.etag)
  expect(finished.departures).toHaveLength(43)

  expect((await served('+1 05:59:59')).departures).toEqual([])
  const friday = await served('+1 06:00:00')
  expect(friday.departures).toHaveLength(44)
  expect(friday.departures[0]).toEqual({
    line: 'yellow-red',
    time: '2026-10-09T09:00:00+03:00',
    state: 'notDeparted',
  })

  // Saturday has the weekend's timetable.
  expect((await served('2026-10-10 05:59:59')).departures).toEqual([])
  const saturday = await served('2026-10-10 06:00:00')
  expect(saturday.departures).toHaveLength(16)
  expect(saturday.departures[0]).toEqual({
    line: 'gray-day',
    time: '2026-10-10T08:30:00+03:00',
    state: 'notDeparted',
  })
  expect(saturday.departures[11]).toEqual({
    line: 'gray-night',
    time: '2026-10-10T19:30:00+03:00',
    state: 'notDeparted',
  })
})

test("with no finished nightly run, every line says that its estimates don't show", async () => {
  const backend = backendByHand()

  expect((await backend.live('08:00:00')).lines).toEqual({
    'yellow-red': { noEstimates: true },
    brown: { noEstimates: true },
    blue: { noEstimates: true },
    purple: { noEstimates: true },
    'gray-day': { noEstimates: true },
    'gray-night': { noEstimates: true },
  })
})

test('once a line has no departure left today, it says that it is finished, and gives its next first departure and the service day that is on', async () => {
  const backend = backendByHand()
  const line = async (clock: string, id: string) => (await backend.live(clock)).lines[id]

  // Sarı-Kırmızı's last departure is at 17:35, and its window closes at 17:45.
  expect(await line('17:44:59', 'yellow-red')).toEqual({ noEstimates: true })
  expect(await line('17:45:00', 'yellow-red')).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-09', time: '2026-10-09T09:00:00+03:00' },
  })
  expect(await line('17:45:00', 'blue')).toEqual({ noEstimates: true })

  // Mor's last departure is after midnight. Its next first departure is on Friday's service day.
  expect(await line('+1 00:49:59', 'purple')).toEqual({ noEstimates: true })
  expect(await line('+1 00:50:00', 'purple')).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-09', time: '2026-10-09T20:30:00+03:00' },
  })

  // A line with no departure at all today isn't finished.
  expect(await line('+1 00:50:00', 'gray-day')).toEqual({ noEstimates: true })
})

test("a line's next first departure is on the next service day it runs: Monday for a weekday's line on a Friday, and Saturday for a weekend's on a Sunday", async () => {
  const friday = backendByHand()
  expect((await friday.live('+1 17:45:00')).lines['yellow-red']).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-12', time: '2026-10-12T09:00:00+03:00' },
  })

  // Gri Sabah's last departure is at 18:30 and Gri Akşam's at 23:30, and their windows stay open for 20 min.
  const sunday = backendByHand()
  expect((await sunday.live('2026-10-11 18:50:00')).lines).toMatchObject({
    'gray-day': {
      finished: true,
      nextFirstDeparture: { serviceDay: '2026-10-17', time: '2026-10-17T08:30:00+03:00' },
    },
    'gray-night': { noEstimates: true },
  })
  expect((await sunday.live('2026-10-11 23:50:00')).lines['gray-night']).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-17', time: '2026-10-17T19:30:00+03:00' },
  })
})

/** The files as committed, with Cumhuriyet Bayramı a holiday with no timetable on Wednesday 28 and Thursday 29 October. */
const withCumhuriyetBayrami: Data = {
  ...data,
  serviceDay(date) {
    const day = data.serviceDay(date)
    if (date !== '2026-10-28' && date !== '2026-10-29') return day
    return { ...day, noTimetable: { kind: 'holiday', name: 'Cumhuriyet Bayramı' }, departures: [] }
  },
}

/** The files as committed, with no timetable entered after Saturday 10 October 2026. */
const withNothingLater: Data = {
  ...data,
  serviceDay(date) {
    const day = data.serviceDay(date)
    if (date <= '2026-10-10') return day
    return { ...day, noTimetable: { kind: 'unavailable' }, departures: [] }
  },
}

test("a day with no timetable is passed over for a line's next first departure, and with no later timetable entered there is none", async () => {
  // Gri's next Saturday is after Cumhuriyet Bayramı.
  const sunday = backendByHand(db.url, withCumhuriyetBayrami)
  expect((await sunday.live('2026-10-25 18:50:00')).lines['gray-day']).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-31', time: '2026-10-31T08:30:00+03:00' },
  })

  // The last day with a timetable.
  const lastDay = backendByHand(db.url, withNothingLater)
  expect((await lastDay.live('2026-10-10 18:50:00')).lines['gray-day']).toEqual({
    noEstimates: true,
    finished: true,
  })
})

test("on a weekend day the lines that run are Gri's, and a line with no departure at all today is never finished", async () => {
  const backend = backendByHand()

  const { departures, lines } = await backend.live('2026-10-10 23:50:00')

  expect(departures).toEqual([])
  expect(lines).toEqual({
    'yellow-red': { noEstimates: true },
    brown: { noEstimates: true },
    blue: { noEstimates: true },
    purple: { noEstimates: true },
    'gray-day': {
      noEstimates: true,
      finished: true,
      nextFirstDeparture: { serviceDay: '2026-10-11', time: '2026-10-11T08:30:00+03:00' },
    },
    'gray-night': {
      noEstimates: true,
      finished: true,
      nextFirstDeparture: { serviceDay: '2026-10-11', time: '2026-10-11T19:30:00+03:00' },
    },
  })
})

test("the departures stay in the response while upstream can't be reached", async () => {
  const backend = backendByHand()

  const { upstreamUnreachable, departures } = await backend.liveWhileQuiet('09:05:00')

  expect(upstreamUnreachable).toBe(true)
  expect(departures).toHaveLength(44)
  expect(departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
})

test('a holiday has no departures: every listed vehicle outside the garage and inside the campus polygon is shown, and the response names the holiday', async () => {
  await record.listed('06 DF 8064', '2026-10-28 09:00:00')
  await record.fix('06 DF 8064', '2026-10-28 09:00:00', a1Gate)
  await record.listed('06 DF 8063', '2026-10-28 09:00:00')
  await record.fix('06 DF 8063', '2026-10-28 09:00:00', inGarage)
  await record.listed('06 GE 5351', '2026-10-28 09:00:00')
  await record.fix('06 GE 5351', '2026-10-28 09:00:00', outsideCampus)
  const backend = backendByHand(db.url, withCumhuriyetBayrami)

  const { vehicles, departures, day } = await backend.live('2026-10-28 09:05:00')

  expect(departures).toEqual([])
  expect(vehicles.map((vehicle) => vehicle.plate)).toEqual(['06 DF 8064'])
  expect(day?.today).toMatchObject({ kind: 'holiday', name: 'Cumhuriyet Bayramı' })
})

test("on a day with no timetable the response gives the date the timetable is back, and each line's first departure that day", async () => {
  const holiday = backendByHand(db.url, withCumhuriyetBayrami)

  // The holiday's second day is passed over: the timetable is back on Friday.
  expect((await holiday.live('2026-10-28 09:05:00')).day?.today).toEqual({
    kind: 'holiday',
    name: 'Cumhuriyet Bayramı',
    back: {
      serviceDay: '2026-10-30',
      firstDepartures: {
        'yellow-red': '2026-10-30T09:00:00+03:00',
        brown: '2026-10-30T18:20:00+03:00',
        blue: '2026-10-30T18:00:00+03:00',
        purple: '2026-10-30T20:30:00+03:00',
      },
    },
  })
})

test('a day whose timetable is unavailable says so, with the date the timetable is back', async () => {
  // September 2026 ran on a timetable nobody has, until the semester started on Monday 28 September.
  await record.listed('06 DF 8064', '2026-09-20 09:00:00')
  await record.fix('06 DF 8064', '2026-09-20 09:00:00', a1Gate)
  const backend = backendByHand()

  const { vehicles, departures, day } = await backend.live('2026-09-20 09:05:00')

  expect(departures).toEqual([])
  expect(vehicles.map((vehicle) => vehicle.plate)).toEqual(['06 DF 8064'])
  expect(day).toEqual({
    today: {
      kind: 'unavailable',
      back: {
        serviceDay: '2026-09-28',
        firstDepartures: {
          'yellow-red': '2026-09-28T09:00:00+03:00',
          brown: '2026-09-28T18:20:00+03:00',
          blue: '2026-09-28T18:00:00+03:00',
          purple: '2026-09-28T20:30:00+03:00',
        },
      },
    },
    tomorrow: { kind: 'unavailable' },
  })
})

test("on the eve of a day with no timetable the response says why tomorrow has none, and a finished line's next first departure is left out", async () => {
  // Tuesday 27 October, the day before Cumhuriyet Bayramı.
  const backend = backendByHand(db.url, withCumhuriyetBayrami)
  const tomorrow = { kind: 'holiday', name: 'Cumhuriyet Bayramı' }

  const morning = await backend.live('2026-10-27 08:00:00')
  expect(morning.day).toEqual({ tomorrow })
  expect(morning.departures).toHaveLength(44)

  // Sarı-Kırmızı's last window closes at 17:45. On another day it would give Friday's 09:00.
  const evening = await backend.live('2026-10-27 17:45:00')
  expect(evening.day).toEqual({ tomorrow })
  expect(evening.lines['yellow-red']).toEqual({ noEstimates: true, finished: true })
})

test('the response carries the day only when today or tomorrow has no timetable', async () => {
  const backend = backendByHand(db.url, withCumhuriyetBayrami)

  // An ordinary Thursday, and the Monday before the holiday.
  expect(await backend.live('09:00:00')).not.toHaveProperty('day')
  expect(await backend.live('2026-10-26 09:00:00')).not.toHaveProperty('day')

  // The holiday's second day: tomorrow has a timetable again.
  expect((await backend.live('2026-10-29 09:00:00')).day).toEqual({
    today: {
      kind: 'holiday',
      name: 'Cumhuriyet Bayramı',
      back: {
        serviceDay: '2026-10-30',
        firstDepartures: {
          'yellow-red': '2026-10-30T09:00:00+03:00',
          brown: '2026-10-30T18:20:00+03:00',
          blue: '2026-10-30T18:00:00+03:00',
          purple: '2026-10-30T20:30:00+03:00',
        },
      },
    },
  })
  expect(await backend.live('2026-10-30 09:00:00')).not.toHaveProperty('day')
})

test('with no later day with a timetable entered, the date the timetable is back and the first departures are left out', async () => {
  // The last day with a timetable is Saturday 10 October.
  const lastDay = backendByHand(db.url, withNothingLater)
  expect((await lastDay.live('2026-10-10 09:00:00')).day).toEqual({ tomorrow: { kind: 'unavailable' } })

  const after = backendByHand(db.url, withNothingLater)
  const { departures, day } = await after.live('2026-10-11 09:00:00')
  expect(departures).toEqual([])
  expect(day).toEqual({ today: { kind: 'unavailable' }, tomorrow: { kind: 'unavailable' } })
})

test('the clock alone changes the response at 06:00, from the eve to the day with no timetable: "today" and "tomorrow" are service days', async () => {
  const backend = backendByHand(db.url, withCumhuriyetBayrami)
  await backend.live('2026-10-27 23:00:00')
  const { served } = backend

  // Wednesday on the calendar, and Tuesday's service day: Mor's 00:30 is still to finish.
  const eve = await served('2026-10-28 00:40:00')
  expect(eve.day).toEqual({ tomorrow: { kind: 'holiday', name: 'Cumhuriyet Bayramı' } })
  expect(eve.departures).toEqual([{ line: 'purple', time: '2026-10-28T00:30:00+03:00', state: 'ghostBus' }])
  expect((await served('2026-10-28 05:59:59')).day).toEqual(eve.day)

  const holiday = await served('2026-10-28 06:00:00')
  expect(holiday.etag).not.toBe(eve.etag)
  expect(holiday.day).toMatchObject({
    today: { kind: 'holiday', name: 'Cumhuriyet Bayramı', back: { serviceDay: '2026-10-30' } },
    tomorrow: { kind: 'holiday', name: 'Cumhuriyet Bayramı' },
  })
  expect(holiday.departures).toEqual([])
  // No line had a departure today, so none is finished.
  expect(holiday.lines['yellow-red']).toEqual({ noEstimates: true })
})

test('the live side never changes a timetable by what the vehicles do: a vehicle that drives on a holiday as one starting a trip does makes no departure', async () => {
  // Out of the garage and past A1 Kapısı at 09:00, when Sarı-Kırmızı departs on a day with a timetable.
  await record.listed('06 DF 8064', '2026-10-28 08:52:00')
  await record.fix('06 DF 8064', '2026-10-28 08:52:00', inGarage)
  await record.fix('06 DF 8064', '2026-10-28 09:00:00', a1Gate)
  await record.fix('06 DF 8064', '2026-10-28 09:03:00', [39.9051, 32.7829])
  const holiday = backendByHand(db.url, withCumhuriyetBayrami)

  const driven = await holiday.live('2026-10-28 09:03:01')
  expect(driven.departures).toEqual([])
  expect(driven.day?.today).toMatchObject({ kind: 'holiday' })
  expect(driven.vehicles.map((vehicle) => vehicle.plate)).toEqual(['06 DF 8064'])
})

test('the live side never drops a timetable by what the vehicles do: a day upstream lists no vehicle on keeps every departure', async () => {
  // The Friday after the holiday, with its timetable back.
  const friday = backendByHand()
  const quiet = await friday.live('2026-10-30 17:00:00')
  expect(quiet.vehicles).toEqual([])
  expect(quiet).not.toHaveProperty('day')
  expect(quiet.departures.map(({ line, time }) => [line, time])).toEqual([
    ['yellow-red', '2026-10-30T17:05:00+03:00'],
    ['yellow-red', '2026-10-30T17:35:00+03:00'],
    ['blue', '2026-10-30T18:00:00+03:00'],
    ['brown', '2026-10-30T18:20:00+03:00'],
    ['blue', '2026-10-30T18:30:00+03:00'],
    ['brown', '2026-10-30T18:40:00+03:00'],
    ['brown', '2026-10-30T19:00:00+03:00'],
    ['blue', '2026-10-30T19:00:00+03:00'],
    ['brown', '2026-10-30T19:20:00+03:00'],
    ['blue', '2026-10-30T19:30:00+03:00'],
    ['brown', '2026-10-30T19:40:00+03:00'],
    ['brown', '2026-10-30T20:00:00+03:00'],
    ['blue', '2026-10-30T20:00:00+03:00'],
    ['purple', '2026-10-30T20:30:00+03:00'],
    ['purple', '2026-10-30T21:10:00+03:00'],
    ['purple', '2026-10-30T21:50:00+03:00'],
    ['purple', '2026-10-30T22:30:00+03:00'],
    ['purple', '2026-10-30T23:10:00+03:00'],
    ['purple', '2026-10-30T23:50:00+03:00'],
    ['purple', '2026-10-31T00:30:00+03:00'],
  ])
})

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

/** Sarı-Kırmızı's path, from `a2Metro` round to it: 12.6 km, with `boteOutbound`, its 3rd stop, 990 m along. */
const sariKirmizi = along('yellow-red')

/** A vehicle's new fixes: each the clock of the poll that showed it first, where it is, and its speed if any. */
async function fixes(plate: string, fixes: [clock: string, place: LatLng, sp?: number][]) {
  for (const [clock, place, sp] of fixes) await record.fix(plate, clock, place, 0, sp)
}

/** What the response at `clock` says of the departure of a line at an HH:MM, after a read of the record then. */
const departureAt = async (backend: ReturnType<typeof backendByHand>, clock: string, line: string, time: string) =>
  (await backend.live(clock)).departures.find(
    (departure) => departure.line === line && departure.time === written(`${time}:00`),
  )

test("a vehicle that leaves a first stop inside a departure's window has started it: the departure is tracked from the leave-event, names its vehicle and says when it started", async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    // Still within 150 m of `a2Metro`.
    ['08:59:00', sariKirmizi(100)],
  ])
  const backend = backendByHand()
  expect(await departureAt(backend, '08:59:01', 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  })

  await record.fix('06 BK 1001', '08:59:20', sariKirmizi(400))

  expect(await departureAt(backend, '08:59:21', 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:20'),
    fix: { place: 400, time: written('08:59:20') },
  })
})

test("a tracked departure's fix has its time to the nearest second, as the stop times that count from it are", async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:20.600', sariKirmizi(400)],
  ])
  const backend = backendByHand()

  expect(await departureAt(backend, '08:59:22', 'yellow-red', '09:00')).toMatchObject({
    fix: { place: 400, time: written('08:59:21') },
  })
})

/** A vehicle listed at `a2Metro`, that leaves it at 08:59:20 and so starts the 09:00 Sarı-Kırmızı. */
async function startsThe0900(plate: string) {
  await record.listed(plate, '08:52:00')
  await fixes(plate, [
    ['08:58:40', sariKirmizi(0)],
    ['08:59:20', sariKirmizi(400)],
  ])
}

const the0900 = (backend: ReturnType<typeof backendByHand>, clock: string) =>
  departureAt(backend, clock, 'yellow-red', '09:00')

test("a start is taken back when its vehicle is in the garage before it confirms, which is known 2 min after it goes in by the backend's clock: its departure is unstarted again, and the vehicle isn't shown", async () => {
  await startsThe0900('06 BK 1001')
  // It goes on reporting in the garage.
  await fixes('06 BK 1001', [
    ['09:00:00', inGarage],
    ['09:01:00', inGarage],
    ['09:01:58', inGarage],
  ])
  const backend = backendByHand()
  // A second short of 2 min in the garage.
  expect((await backend.live('09:01:59')).vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(await the0900(backend, '09:01:59')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })

  // No poll has been successful since, and the record hasn't been read.
  const served = await backend.served('09:02:00')

  expect(served.vehicles).toEqual([])
  expect(served.departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
})

test('a start is taken back when its vehicle comes back by the first stop before it confirms: its departure is unstarted again, and the vehicle hasn’t lost it: it is a waiting bus again, which can start it again', async () => {
  await startsThe0900('06 BK 1001')
  const backend = backendByHand()
  expect(await the0900(backend, '08:59:21')).toMatchObject({ state: 'tracked' })

  // 172 m from `a2Metro`.
  await record.fix('06 BK 1001', '08:59:40', sariKirmizi(250))

  const [lng, lat] = data.lines.find((line) => line.id === 'yellow-red')!.path.pointAt(250)
  const live = await backend.live('08:59:41')
  expect(live.vehicles).toEqual([{ plate: '06 BK 1001', lat, lng, listedAt: written('08:52:00'), at: 'elsewhere' }])
  expect(live.departures[0]).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  })

  await fixes('06 BK 1001', [
    ['09:01:00', sariKirmizi(0)],
    ['09:01:20', sariKirmizi(400)],
  ])

  expect(await the0900(backend, '09:01:21')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('09:01:20'),
  })
})

test('a departure whose start was taken back is started by another vehicle that leaves its first stop inside its window', async () => {
  await startsThe0900('06 BK 1001')
  await record.fix('06 BK 1001', '09:00:00', inGarage)
  await record.listed('06 BK 1002', '08:55:00')
  await record.fix('06 BK 1002', '09:02:20', sariKirmizi(0))
  const backend = backendByHand()
  expect(await the0900(backend, '09:02:21')).toMatchObject({ state: 'ghostBus' })

  await record.fix('06 BK 1002', '09:02:40', sariKirmizi(400))

  const live = await backend.live('09:02:41')
  expect(live.vehicles).toEqual([{ plate: '06 BK 1002' }])
  expect(live.departures[0]).toMatchObject({ state: 'tracked', vehicle: '06 BK 1002', startedAt: written('09:02:40') })
})

/**
 * A vehicle first seen at `doguYurtlar`, that leaves it at 17:58 inside the 18:00 Lacivert's window and passes
 * `kkm`, Lacivert's 3rd stop, so that its start confirms. Kırmızı drives the same road from there, for 3.4 km.
 */
async function startsThe1800Lacivert(plate: string) {
  await record.listed(plate, '17:57:00')
  await fixes(plate, [
    ['17:57:40', sariKirmizi(7900)],
    ['17:58:00', sariKirmizi(8300)],
    ['17:59:00', sariKirmizi(8800)],
  ])
}

test('a start is taken back when its vehicle takes the road of another line, though it had confirmed: its departure is unstarted again, and the vehicle is an unmatched vehicle', async () => {
  await startsThe1800Lacivert('06 BK 1001')
  await record.fix('06 BK 1001', '18:05:00', sariKirmizi(11300))
  const backend = backendByHand()
  expect(await departureAt(backend, '18:05:01', 'blue', '18:00')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('17:58:00'),
  })

  // Kırmızı's road, 380 m from Lacivert's and Mor's.
  await record.fix('06 BK 1001', '18:06:00', sariKirmizi(11700))

  // Its listing had made it expected for the 18:00, which it has lost.
  const live = await backend.live('18:06:01')
  expect(live.vehicles).toEqual([
    expect.objectContaining({
      plate: '06 BK 1001',
      listedAt: written('17:57:00'),
      lost: { line: 'blue', time: written('18:00:00') },
      at: 'elsewhere',
    }),
  ])
  expect(live.departures[0]).toEqual({ line: 'blue', time: written('18:00:00'), state: 'ghostBus' })
})

test('a start that hasn’t confirmed 25 min after its leave-event still stands, while its vehicle is listed and out of the garage', async () => {
  await startsThe0900('06 BK 1001')
  // 600 m along, short of `boteOutbound`, Sarı-Kırmızı's 3rd stop.
  await record.fix('06 BK 1001', '09:30:00', sariKirmizi(600))
  const backend = backendByHand()

  expect(await the0900(backend, '09:30:01')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:20'),
    fix: { place: 600, time: written('09:30:00') },
  })
})

/** A vehicle that starts the 09:00 Sarı-Kırmızı, and whose start confirms past `boteOutbound`, 990 m along. */
async function drivesThe0900(plate: string) {
  await startsThe0900(plate)
  // No further: a fix more than 30 m/s ahead of the one before isn't kept.
  await record.fix(plate, '08:59:40', sariKirmizi(995))
}

test('a tracked trip ends on arrival: its departure is finished and leaves the response, and its vehicle is back, a waiting bus for the first departure after its return from the first stop it is nearest', async () => {
  await drivesThe0900('06 BK 1001')
  // 300 m before `a2Metro`: not back within 200 m yet.
  await record.fix('06 BK 1001', '09:24:40', sariKirmizi(-300))
  const backend = backendByHand()
  expect(await the0900(backend, '09:24:41')).toMatchObject({
    state: 'tracked',
    fix: { place: 12326, time: written('09:24:40') },
  })

  await record.fix('06 BK 1001', '09:25:00', sariKirmizi(-100))

  const live = await backend.live('09:25:01')
  // The 09:20's time has passed.
  expect(live.departures.slice(0, 2)).toEqual([
    { line: 'yellow-red', time: written('09:20:00'), state: 'ghostBus' },
    { line: 'yellow-red', time: written('09:40:00'), state: 'notDeparted', expected: ['06 BK 1001'] },
  ])
  const [lat, lng] = sariKirmizi(-100)
  expect(live.vehicles).toEqual([
    { plate: '06 BK 1001', lat, lng, listedAt: written('08:52:00'), at: 'firstStop' },
  ])
})

/**
 * A vehicle that starts the 17:35 Sarı-Kırmızı at 17:36, and is at `doguYurtlar`, Lacivert's first stop, at
 * `clock`.
 */
async function drivesToDoguYurtlar(plate: string, clock: string) {
  await record.listed(plate, '17:28:00')
  await fixes(plate, [
    ['17:35:40', sariKirmizi(0)],
    ['17:36:00', sariKirmizi(400)],
    ['17:36:40', sariKirmizi(1200)],
    [clock, sariKirmizi(7900)],
  ])
}

test('a vehicle on a trip that leaves another line’s first stop inside a window there starts nothing: it is its trip passing through', async () => {
  // The 18:00 Lacivert's window opens at 17:55.
  await drivesToDoguYurtlar('06 BK 1001', '17:59:40')
  await record.fix('06 BK 1001', '18:00:00', sariKirmizi(8300))
  const backend = backendByHand()

  const live = await backend.live('18:00:01')

  expect(live.departures.slice(0, 2)).toEqual([
    expect.objectContaining({ line: 'yellow-red', state: 'tracked', fix: { place: 8300, time: written('18:00:00') } }),
    { line: 'blue', time: written('18:00:00'), state: 'ghostBus' },
  ])
})

test('a tracked trip ends when its vehicle starts another trip', async () => {
  // Over 40 min after its start, the trip no longer keeps its vehicle from starting.
  await drivesToDoguYurtlar('06 BK 1001', '18:29:40')
  const backend = backendByHand()
  expect((await backend.live('18:29:41')).departures[0]).toMatchObject({ line: 'yellow-red', state: 'tracked' })

  await record.fix('06 BK 1001', '18:30:00', sariKirmizi(8300))

  const live = await backend.live('18:30:01')
  expect(live.departures[0]).toEqual({
    line: 'blue',
    time: written('18:30:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('18:30:00'),
    // Lacivert's path starts at `doguYurtlar`, 7,902 m along Sarı-Kırmızı's.
    fix: { place: 398, time: written('18:30:00') },
  })
  expect(live.vehicles).toEqual([{ plate: '06 BK 1001' }])
})

/** What a response says of the departure of a line at an HH:MM. */
const departureIn = ({ departures }: LiveResponse, line: string, time: string) =>
  departures.find((departure) => departure.line === line && departure.time === written(`${time}:00`))

test("a tracked departure is a ghost bus once its vehicle's latest fix is over 60 s old, by the backend's clock: it keeps that fix and names no vehicle, and the vehicle isn't shown. A new fix while it is still listed makes it tracked again", async () => {
  await drivesThe0900('06 BK 1001')
  await record.fix('06 BK 1001', '09:04:00', sariKirmizi(3000))
  const backend = backendByHand()
  const atAMinute = await backend.live('09:05:00')
  expect(departureIn(atAMinute, 'yellow-red', '09:00')).toMatchObject({ state: 'tracked' })

  // No read of the record since.
  const served = await backend.served('09:05:01')

  expect(served.vehicles).toEqual([])
  expect(departureIn(served, 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'ghostBus',
    fix: { place: 3000, time: written('09:04:00') },
  })

  await record.fix('06 BK 1001', '09:05:10', sariKirmizi(3500))

  const tracked = await backend.live('09:05:11')
  expect(tracked.vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(departureIn(tracked, 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:20'),
    fix: { place: 3500, time: written('09:05:10') },
  })
})

test('a listing that closes before its start confirms takes nothing back: the departure is a ghost bus carried on from the last fix, and tracked again when the trip resumes', async () => {
  await startsThe0900('06 BK 1001')
  await record.unlisted('06 BK 1001', '08:59:30')
  const backend = backendByHand()

  const lost = await backend.live('08:59:31')

  expect(lost.vehicles).toEqual([])
  expect(departureIn(lost, 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'ghostBus',
    fix: { place: 400, time: written('08:59:20') },
  })

  await listedAt('06 BK 1001', '09:01:00', sariKirmizi(1200))

  expect(departureIn(await backend.live('09:01:01'), 'yellow-red', '09:00')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:20'),
    fix: { place: 1200, time: written('09:01:00') },
  })
})

test("once the last successful poll is 35 s old, before the logger has written the blind spot's row, every tracked bus is a ghost bus carried on from its last fix. A second short of that, nothing changes", async () => {
  await drivesThe0900('06 BK 1001')
  const backend = backendByHand()
  await backend.live('08:59:41')

  const short = await backend.liveWhileQuiet('09:00:15')
  expect(short.upstreamUnreachable).toBeUndefined()
  expect(short.vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(departureIn(short, 'yellow-red', '09:00')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })

  const quiet = await backend.liveWhileQuiet('09:00:16')

  expect(quiet.upstreamUnreachable).toBe(true)
  expect(quiet.vehicles).toEqual([])
  expect(departureIn(quiet, 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'ghostBus',
    fix: { place: 995, time: written('08:59:40') },
  })
})

test('a line isn’t finished while its last departure is tracked, and is once that trip ends', async () => {
  // Sarı-Kırmızı's last departure is the 17:35, and its window closes at 17:45.
  await drivesToDoguYurtlar('06 BK 1001', '17:50:00')
  const backend = backendByHand()
  const underway = await backend.live('17:50:01')
  expect(underway.departures[0]).toMatchObject({ line: 'yellow-red', state: 'tracked' })
  expect(underway.lines['yellow-red']).toEqual({ noEstimates: true })

  await record.fix('06 BK 1001', '18:02:00', sariKirmizi(-100))

  const arrived = await backend.live('18:02:01')
  expect(arrived.lines['yellow-red']).toMatchObject({ finished: true })
})

test('a backend started mid-trip shows the same trips as one that ran all day', async () => {
  const allDay = backendByHand()
  // Listed since before 06:00, it drives the 09:00 Sarı-Kırmızı.
  await record.listed('06 BK 1001', '05:50:00')
  await record.fix('06 BK 1001', '05:50:00', sariKirmizi(0))
  await allDay.live('05:55:00')
  await fixes('06 BK 1001', [
    ['08:58:40', sariKirmizi(100)],
    ['08:59:20', sariKirmizi(400)],
  ])
  await allDay.live('08:59:21')
  await fixes('06 BK 1001', [
    ['08:59:40', sariKirmizi(1200)],
    ['09:04:00', sariKirmizi(3000)],
  ])
  // Another leaves `a2Metro` inside the 09:20's window, and drives into the garage.
  await record.listed('06 BK 1002', '09:10:00')
  await fixes('06 BK 1002', [
    ['09:17:00', sariKirmizi(0)],
    ['09:17:20', sariKirmizi(400)],
  ])
  await allDay.live('09:17:21')
  // The first one's listing closes at 09:04:10, which the logger writes ten polls later.
  await record.fix('06 BK 1002', '09:18:00', inGarage)
  await record.unlisted('06 BK 1001', '09:04:10')
  await allDay.live('09:18:01')
  // It is listed again ahead on its line's path, and its trip resumes.
  await record.listed('06 BK 1001', '09:19:00')
  await record.fix('06 BK 1001', '09:19:00', sariKirmizi(9000))
  await allDay.live('09:19:01')
  // The one in the garage has its start taken back at 09:20, and a third starts the 09:20 after that.
  await record.listed('06 BK 1003', '09:15:00')
  await fixes('06 BK 1003', [
    ['09:19:40', sariKirmizi(0)],
    ['09:20:20', sariKirmizi(400)],
  ])
  await record.fix('06 BK 1001', '09:20:00', sariKirmizi(9400))
  await allDay.live('09:20:21')

  const restarted = backendByHand()

  const served = await restarted.live('09:21:00')
  expect(served.vehicles).toEqual([{ plate: '06 BK 1001' }, { plate: '06 BK 1003' }])
  expect(served.departures.slice(0, 2)).toEqual([
    {
      line: 'yellow-red',
      time: written('09:00:00'),
      state: 'tracked',
      vehicle: '06 BK 1001',
      startedAt: written('08:59:20'),
      fix: { place: 9400, time: written('09:20:00') },
    },
    {
      line: 'yellow-red',
      time: written('09:20:00'),
      state: 'tracked',
      vehicle: '06 BK 1003',
      startedAt: written('09:20:20'),
      fix: { place: 400, time: written('09:20:20') },
    },
  ])
  expect(await allDay.live('09:21:00')).toEqual(served)
  // The same bytes.
  const etagOf = async (backend: typeof allDay) => (await backend.ask('09:21:00')).headers.get('ETag')
  expect(await etagOf(restarted)).toBe(await etagOf(allDay))
})

/** Mor's path, from `a1Kapisi` round to it: 11.5 km, with its 3rd stop 1,275 m along. */
const mor = along('purple')

/** A vehicle listed at `clock`, with its listing's first fix at `place`. */
async function listedAt(plate: string, clock: string, place: LatLng) {
  await record.listed(plate, clock)
  await record.fix(plate, clock, place)
}

/** What a response says of the 20:30 Mor. */
const the2030 = (live: LiveResponse) =>
  live.departures.find(({ line, time }) => line === 'purple' && time === written('20:30:00'))

test('a listing makes its vehicle expected for the departure due 0 to 9 min after it opened: the departure names it, and the vehicle is shown where its latest fix is, in the garage too, and says that the fix is inside the garage polygon', async () => {
  await record.listed('06 BK 1001', '20:22:00')
  await record.fix('06 BK 1001', '20:22:00', inGarage)
  const backend = backendByHand()

  // Over 2 min into its stay in the garage, where an unmatched vehicle isn't shown.
  const live = await backend.live('20:25:00')

  expect(the2030(live)).toEqual({
    line: 'purple',
    time: written('20:30:00'),
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  })
  expect(live.vehicles).toEqual([
    { plate: '06 BK 1001', lat: 39.9052, lng: 32.7707, listedAt: written('20:22:00'), at: 'garage' },
  ])
})

test('a listing assigns the departure due up to 9 min after it opened, and none that is due later or was due before it opened', async () => {
  // 9 min before the 20:30 Mor, and a second more.
  await listedAt('06 BK 1001', '20:21:00', a1Gate)
  await listedAt('06 BK 1002', '20:20:59', a1Gate)
  // At its departure time, and a second after.
  await listedAt('06 BK 1003', '20:30:00', a1Gate)
  await listedAt('06 BK 1004', '20:30:01', a1Gate)
  const backend = backendByHand()

  const live = await backend.live('20:30:02')

  expect(the2030(live)).toMatchObject({ expected: ['06 BK 1001', '06 BK 1003'] })
  // A waiting bus says where its latest fix is, and an unmatched vehicle doesn't.
  expect(live.vehicles.map((vehicle) => ('at' in vehicle ? 'waiting' : 'unmatched'))).toEqual([
    'waiting',
    'unmatched',
    'waiting',
    'unmatched',
  ])
})

test('a departure names every listed vehicle expected for it, the one whose latest fix is nearest its first stop first, and each says where that fix is: inside the garage polygon, within 150 m of the first stop, or anywhere else', async () => {
  await listedAt('06 BK 1001', '20:22:00', inGarage)
  // 500 m along Mor's path, and 140 m.
  await listedAt('06 BK 1002', '20:23:00', mor(500))
  await listedAt('06 BK 1003', '20:24:00', mor(500))
  await record.fix('06 BK 1003', '20:25:00', mor(140))
  const backend = backendByHand()

  const live = await backend.live('20:25:01')

  expect(the2030(live)).toMatchObject({ expected: ['06 BK 1003', '06 BK 1002', '06 BK 1001'] })
  expect(live.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', at: 'garage' }),
    expect.objectContaining({ plate: '06 BK 1002', at: 'elsewhere' }),
    expect.objectContaining({ plate: '06 BK 1003', at: 'firstStop' }),
  ])
})

test('of two departures due at the same time, a listing assigns the one whose first stop is nearest the vehicle', async () => {
  // The 19:00 Kahverengi departs from `a1Kapisi`, and the 19:00 Lacivert from `doguYurtlar`.
  await listedAt('06 BK 1001', '18:52:00', a1Gate)
  await listedAt('06 BK 1002', '18:52:00', sariKirmizi(7900))
  const backend = backendByHand()

  const { departures } = await backend.live('18:55:00')

  const at1900 = departures.filter(({ time }) => time === written('19:00:00'))
  expect(at1900).toEqual([
    expect.objectContaining({ line: 'brown', expected: ['06 BK 1001'] }),
    expect.objectContaining({ line: 'blue', expected: ['06 BK 1002'] }),
  ])
})

/** The files as committed, with one more departure on every service day: a Kahverengi at `at`, as "20:26". */
const withAKahverengi = (at: string): Data => ({
  ...data,
  serviceDay(date) {
    const day = data.serviceDay(date)
    const time = ServiceTime.fromFormat(at, 'HH:mm')!
    const made = {
      line: data.lines.find((line) => line.id === 'brown')!,
      time,
      window: { from: time.minus({ minutes: 3 }), to: time.plus({ minutes: 2 }) },
    }
    const departures = [...day.departures, made].sort((a, b) => a.time.seconds - b.time.seconds)
    return { ...day, departures }
  },
})

test('of two departures due within 9 min of a listing, it assigns the one due closest to 8 min after it opened', async () => {
  // The made-up 20:26 Kahverengi is due 4 min after, and the 20:30 Mor 8 min after.
  await listedAt('06 BK 1001', '20:22:00', a1Gate)
  // For this one the 20:26 is due 9 min after, and the 20:30 is too far ahead.
  await listedAt('06 BK 1002', '20:17:00', a1Gate)
  const backend = backendByHand(db.url, withAKahverengi('20:26'))

  const { departures } = await backend.live('20:23:00')

  expect(departures.filter(({ state }) => state === 'notDeparted').slice(0, 2)).toEqual([
    { line: 'brown', time: written('20:26:00'), state: 'notDeparted', expected: ['06 BK 1002'] },
    { line: 'purple', time: written('20:30:00'), state: 'notDeparted', expected: ['06 BK 1001'] },
  ])
})

test('of two departures as close to 8 min after a listing opened, it assigns the earlier', async () => {
  // The made-up 20:28 Kahverengi is due 7 min after, and the 20:30 Mor 9 min after.
  await listedAt('06 BK 1001', '20:21:00', a1Gate)
  const backend = backendByHand(db.url, withAKahverengi('20:28'))

  const { departures } = await backend.live('20:23:00')

  expect(departures.filter(({ state }) => state === 'notDeparted').slice(0, 2)).toEqual([
    { line: 'brown', time: written('20:28:00'), state: 'notDeparted', expected: ['06 BK 1001'] },
    { line: 'purple', time: written('20:30:00'), state: 'notDeparted' },
  ])
})

test("a departure whose time has passed with no start is due while a vehicle is expected for it, for 3 min: then the vehicle loses it, the departure is a ghost bus, and the vehicle is an unmatched vehicle that names the departure while its window is open. The clock alone makes each change", async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  const [lng, lat] = data.lines.find((line) => line.id === 'purple')!.path.pointAt(0)
  const listed = { plate: '06 BK 1001', lat, lng, listedAt: written('20:22:00') }
  expect(the2030(await backend.live('20:29:59'))).toMatchObject({ state: 'notDeparted', expected: ['06 BK 1001'] })

  const due = await backend.served('20:30:00')
  expect(the2030(due)).toEqual({
    line: 'purple',
    time: written('20:30:00'),
    state: 'due',
    expected: ['06 BK 1001'],
  })
  expect(due.vehicles).toEqual([{ ...listed, at: 'firstStop' }])
  expect(the2030(await backend.served('20:32:59'))).toMatchObject({ state: 'due' })

  const lost = await backend.served('20:33:00')
  expect(the2030(lost)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'ghostBus' })
  expect(lost.vehicles).toEqual([
    { ...listed, lost: { line: 'purple', time: written('20:30:00') }, at: 'firstStop' },
  ])

  // The 20:30's window closes at 20:50.
  expect((await backend.served('20:49:59')).vehicles).toEqual([expect.objectContaining({ lost: expect.anything() })])
  expect((await backend.served('20:50:00')).vehicles).toEqual([listed])
})

test('a departure is a ghost bus from the time its last expected vehicle loses it, when that is before 3 min after its departure time: here upstream unlists the vehicle', async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  expect(the2030(await backend.live('20:31:00'))).toMatchObject({ state: 'due' })

  // The logger writes the close ten polls after the last poll that showed the vehicle.
  await record.unlisted('06 BK 1001', '20:31:00')

  const live = await backend.live('20:32:00')
  expect(the2030(live)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'ghostBus' })
  expect(live.vehicles).toEqual([])
})

/** A vehicle no listing assigned the 20:30 Mor, that leaves `a1Kapisi` at 20:29:20 and so starts it. */
async function startsThe2030(plate: string) {
  await record.listed(plate, '20:10:00')
  await fixes(plate, [
    ['20:28:40', mor(0)],
    ['20:29:20', mor(400)],
  ])
}

test('an expected vehicle loses its departure when another vehicle starts it, and has lost it still when that start is taken back', async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(500))
  await startsThe2030('06 BK 1002')
  const backend = backendByHand()

  const started = await backend.live('20:29:21')
  expect(the2030(started)).toMatchObject({ state: 'tracked', vehicle: '06 BK 1002' })
  const lostThe2030 = { lost: { line: 'purple', time: written('20:30:00') } }
  expect(started.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', ...lostThe2030, at: 'elsewhere' }),
    { plate: '06 BK 1002' },
  ])

  // The one that started it comes back by the first stop before its start confirms.
  await record.fix('06 BK 1002', '20:29:40', mor(100))

  const takenBack = await backend.live('20:29:41')
  expect(the2030(takenBack)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'notDeparted' })
  expect(takenBack.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', lost: { line: 'purple', time: written('20:30:00') } }),
    expect.not.objectContaining({ lost: expect.anything() }),
  ])
})

test('a new listing decides afresh what its vehicle is expected for: the departure it lost again, or nothing, and then it names no departure it lost', async () => {
  await listedAt('06 BK 1001', '20:22:00', a1Gate)
  const backend = backendByHand()
  await backend.live('20:22:01')

  // Upstream unlists it, so it loses the 20:30, and lists it again 4 min before the 20:30.
  await record.unlisted('06 BK 1001', '20:24:00')
  await listedAt('06 BK 1001', '20:26:00', a1Gate)

  const again = await backend.live('20:26:01')
  expect(the2030(again)).toMatchObject({ state: 'notDeparted', expected: ['06 BK 1001'] })
  expect(again.vehicles).toEqual([
    { plate: '06 BK 1001', lat: 39.907168, lng: 32.784343, listedAt: written('20:26:00'), at: 'firstStop' },
  ])

  // It is unlisted again, and its next listing opens after the 20:30's time, with no departure due in 9 min.
  await record.unlisted('06 BK 1001', '20:28:00')
  await listedAt('06 BK 1001', '20:31:00', a1Gate)

  const afresh = await backend.live('20:31:01')
  expect(the2030(afresh)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'ghostBus' })
  expect(afresh.vehicles).toEqual([
    { plate: '06 BK 1001', lat: 39.907168, lng: 32.784343, listedAt: written('20:31:00') },
  ])
})

test('a vehicle that lost its departure can still start it: a start always wins, and the departure is tracked', async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  expect(the2030(await backend.live('20:33:30'))).toMatchObject({ state: 'ghostBus' })

  await record.fix('06 BK 1001', '20:34:00', mor(400))

  const live = await backend.live('20:34:01')
  expect(the2030(live)).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001', startedAt: written('20:34:00') })
  expect(live.vehicles).toEqual([{ plate: '06 BK 1001' }])
})

test('a vehicle whose start is taken back because it is in the garage has lost its departure, which is a ghost bus from then, before 3 min after its time', async () => {
  await startsThe0900('06 BK 1001')
  await record.fix('06 BK 1001', '09:00:00', inGarage)
  // It drives out again, and is back at `a2Metro` at 09:02:30.
  await record.fix('06 BK 1001', '09:02:30', sariKirmizi(0))
  const backend = backendByHand()

  const live = await backend.live('09:02:31')

  expect(live.departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
  expect(live.vehicles).toEqual([
    expect.objectContaining({
      plate: '06 BK 1001',
      lost: { line: 'yellow-red', time: written('09:00:00') },
      at: 'firstStop',
    }),
  ])
})

test('a vehicle whose start was taken back at the first stop loses its departure 3 min after the departure time, as one that never started it', async () => {
  await startsThe0900('06 BK 1001')
  // 172 m from `a2Metro`.
  await record.fix('06 BK 1001', '08:59:40', sariKirmizi(250))
  const backend = backendByHand()
  expect(await the0900(backend, '09:02:59')).toMatchObject({ state: 'due', expected: ['06 BK 1001'] })

  const live = await backend.served('09:03:00')

  expect(live.departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
  expect(live.vehicles).toEqual([
    expect.objectContaining({ lost: { line: 'yellow-red', time: written('09:00:00') }, at: 'elsewhere' }),
  ])
})

test("while upstream can't be reached a due departure stays due, and names no expected vehicle", async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  expect(the2030(await backend.live('20:30:30'))).toMatchObject({ state: 'due', expected: ['06 BK 1001'] })

  const quiet = await backend.liveWhileQuiet('20:31:05')

  expect(quiet.upstreamUnreachable).toBe(true)
  expect(quiet.vehicles).toEqual([])
  expect(the2030(quiet)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'due' })
})

test("a vehicle listed before and after a blind spot keeps the departure it was expected for: a listing the blind spot closes isn't an unlisting, and the new listing assigns nothing by itself. It is a waiting bus with no pin while its listing is closed", async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  await backend.live('20:24:00')

  const during = await backend.liveWhileQuiet('20:24:35')
  expect(during.vehicles).toEqual([])
  expect(the2030(during)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'notDeparted' })

  await record.blindSpot('20:24:00', '20:31:00', { '06 BK 1001': mor(0) })

  // A listing that opened at 20:31 would be for a later departure.
  const after = await backend.liveWhileQuiet('20:31:01')
  const [lat, lng] = mor(0)
  expect(after.vehicles).toEqual([{ plate: '06 BK 1001', lat, lng, listedAt: written('20:31:00'), at: 'firstStop' }])
  expect(the2030(after)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'due', expected: ['06 BK 1001'] })
})

test('a vehicle listed before a blind spot and not after it has lost the departure it was expected for: its listing closed in the blind spot', async () => {
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  const backend = backendByHand()
  await backend.live('20:24:00')

  // Upstream lists another vehicle after it.
  await record.blindSpot('20:24:00', '20:27:00', { '06 BK 1002': a1Gate })

  expect(the2030(await backend.live('20:30:01'))).toMatchObject({ state: 'ghostBus' })
})

test('a vehicle first seen after a blind spot is expected for nothing, though its listing opens 8 min before a departure', async () => {
  await record.polled('20:20:00')
  await record.blindSpot('20:20:00', '20:22:00', { '06 BK 1002': mor(0) })
  const backend = backendByHand()

  const live = await backend.liveWhileQuiet('20:22:01')

  expect(the2030(live)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'notDeparted' })
  const [lat, lng] = mor(0)
  expect(live.vehicles).toEqual([{ plate: '06 BK 1002', lat, lng, listedAt: written('20:22:00') }])
})

test("a tracked bus's trip goes on across a blind spot by the rule for a resume: listed again within 15 min, ahead on its line's path", async () => {
  await tracksThe1820('06 BK 1002')
  await record.polled('18:20:31')
  await record.blindSpot('18:20:31', '18:22:00', { '06 BK 1002': brown(1000) })
  const backend = backendByHand()

  const live = await backend.liveWhileQuiet('18:22:01')

  expect(live.vehicles).toEqual([{ plate: '06 BK 1002' }])
  expect(departureIn(live, 'brown', '18:20')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1002',
    fix: { place: 1000, time: written('18:22:00') },
  })
})

test('a vehicle whose trip is over after a blind spot is expected for nothing, though its new listing opens 8 min before a departure', async () => {
  await tracksThe1820('06 BK 1002')
  await record.polled('18:31:00')
  // Its trip doesn't resume off its line's path. A waiting bus would be shown there.
  await record.blindSpot('18:31:00', '18:32:00', { '06 BK 1002': outsideCampus })
  const backend = backendByHand()

  const live = await backend.liveWhileQuiet('18:32:01')

  expect(departureIn(live, 'brown', '18:20')).toBeUndefined()
  expect(departureIn(live, 'brown', '18:40')).toEqual({
    line: 'brown',
    time: written('18:40:00'),
    state: 'notDeparted',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  })
  expect(live.vehicles).toEqual([])
})

test('a backend restarted during or after a blind spot shows what one that ran through it shows', async () => {
  await tracksThe1820('06 BK 1002')
  const allDay = backendByHand()
  await allDay.live('18:20:31')
  await record.fix('06 BK 1002', '18:33:00', brown(2000))
  await listedAt('06 BK 1001', '18:32:00', brown(0))
  await allDay.live('18:33:00')
  /** What `backend` serves at `clock` with no successful poll since 18:33, and that `allDay` serves the same. */
  const sameAsAllDay = async (backend: typeof allDay, clock: string) => {
    const served = await backend.liveWhileQuiet(clock)
    expect(await allDay.liveWhileQuiet(clock)).toEqual(served)
    const etagOf = async (backend: typeof allDay) => (await backend.ask(clock)).headers.get('ETag')
    expect(await etagOf(backend)).toBe(await etagOf(allDay))
    return served
  }

  const during = backendByHand()
  const quiet = await sameAsAllDay(during, '18:33:40')
  expect(quiet.vehicles).toEqual([])
  expect(departureIn(quiet, 'brown', '18:20')).toMatchObject({ state: 'ghostBus', fix: { place: 2000 } })

  await record.blindSpot('18:33:00', '18:34:00', { '06 BK 1002': brown(2300), '06 BK 1001': brown(0) })

  const after = await sameAsAllDay(backendByHand(), '18:34:01')
  expect(await during.liveWhileQuiet('18:34:01')).toEqual(after)
  expect(after.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', at: 'firstStop' }),
    { plate: '06 BK 1002' },
  ])
  expect(departureIn(after, 'brown', '18:20')).toMatchObject({ state: 'tracked', fix: { place: 2300 } })
  expect(departureIn(after, 'brown', '18:40')).toMatchObject({ state: 'notDeparted', expected: ['06 BK 1001'] })
})

test("a start inside a blind spot counts: its leave-event pairs the vehicle's last fix before the blind spot with its first one after", async () => {
  await record.listed('06 BK 1001', '08:52:00')
  await record.fix('06 BK 1001', '08:58:40', sariKirmizi(0))
  await record.polled('08:59:00')
  await record.blindSpot('08:59:00', '08:59:40', { '06 BK 1001': sariKirmizi(400) })
  const backend = backendByHand()

  const live = await backend.liveWhileQuiet('08:59:41')

  expect(live.vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(departureIn(live, 'yellow-red', '09:00')).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:40'),
    fix: { place: 400, time: written('08:59:40') },
  })
})

test('a departure nobody started across a blind spot is a ghost bus on the map, during it and after', async () => {
  await record.polled('08:58:00')
  const backend = backendByHand()
  const ghostBus = { line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' }

  expect(departureIn(await backend.liveWhileQuiet('09:00:00'), 'yellow-red', '09:00')).toEqual(ghostBus)

  await record.blindSpot('08:58:00', '09:01:00', {})

  expect(departureIn(await backend.liveWhileQuiet('09:01:01'), 'yellow-red', '09:00')).toEqual(ghostBus)
})

/**
 * What `allDay` serves at `clock`, after a read of the record then. A backend started then serves the same
 * bytes.
 */
async function sameFromARestart(allDay: ReturnType<typeof backendByHand>, clock: string) {
  const served = await allDay.live(clock)
  const restarted = backendByHand()
  expect(await restarted.live(clock)).toEqual(served)
  const etagOf = async (backend: typeof allDay) => (await backend.ask(clock)).headers.get('ETag')
  expect(await etagOf(restarted)).toBe(await etagOf(allDay))
  return served
}

test('a backend started while a bus is waiting, while its departure is due, after it lost the departure and after it started it late shows the same as one that ran all day', async () => {
  const allDay = backendByHand()
  await listedAt('06 BK 1001', '20:22:00', inGarage)
  await listedAt('06 BK 1002', '20:24:00', mor(500))

  const waiting = await sameFromARestart(allDay, '20:25:00')
  expect(the2030(waiting)).toMatchObject({ state: 'notDeparted', expected: ['06 BK 1002', '06 BK 1001'] })

  await record.fix('06 BK 1001', '20:29:00', mor(0))
  const due = await sameFromARestart(allDay, '20:31:00')
  expect(the2030(due)).toMatchObject({ state: 'due', expected: ['06 BK 1001', '06 BK 1002'] })

  const lost = await sameFromARestart(allDay, '20:33:30')
  expect(the2030(lost)).toMatchObject({ state: 'ghostBus' })
  expect(lost.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', lost: { line: 'purple', time: written('20:30:00') } }),
    expect.objectContaining({ plate: '06 BK 1002', lost: { line: 'purple', time: written('20:30:00') } }),
  ])

  await record.fix('06 BK 1001', '20:34:00', mor(400))
  const startedLate = await sameFromARestart(allDay, '20:34:01')
  expect(the2030(startedLate)).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })
  expect(startedLate.vehicles).toEqual([{ plate: '06 BK 1001' }, expect.objectContaining({ plate: '06 BK 1002' })])
})

test('a start read after the clock had its vehicle lose the departure is shown as by a backend started later: a leave-event from before 3 min after the departure time, and its vehicle back by the first stop after', async () => {
  const allDay = backendByHand()
  await listedAt('06 BK 1001', '20:22:00', mor(0))
  await allDay.live('20:32:50')
  // The fix that leaves the first stop is polled at 20:32:58, and reaches this backend after 20:33:00.
  await record.fix('06 BK 1001', '20:32:58', mor(400))
  expect(the2030(await allDay.served('20:33:00'))).toMatchObject({ state: 'ghostBus' })
  expect(the2030(await allDay.live('20:33:02'))).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })

  await record.fix('06 BK 1001', '20:33:20', mor(100))

  const takenBack = await sameFromARestart(allDay, '20:33:21')
  expect(the2030(takenBack)).toEqual({ line: 'purple', time: written('20:30:00'), state: 'ghostBus' })
  expect(takenBack.vehicles).toEqual([
    expect.objectContaining({ lost: { line: 'purple', time: written('20:30:00') }, at: 'firstStop' }),
  ])
})

test('a vehicle whose start step 4 rejects has lost its departure, which is a ghost bus from then, before 3 min after its time', async () => {
  await startsThe1800Lacivert('06 BK 1001')
  // Kırmızı's road, at 18:01.
  await record.fix('06 BK 1001', '18:01:00', sariKirmizi(11700))
  const backend = backendByHand()

  const live = await backend.live('18:01:01')

  expect(live.departures[0]).toEqual({ line: 'blue', time: written('18:00:00'), state: 'ghostBus' })
  expect(live.vehicles).toEqual([
    expect.objectContaining({ lost: { line: 'blue', time: written('18:00:00') }, at: 'elsewhere' }),
  ])
})

test('a listing that assigns a departure another vehicle has started makes its vehicle one that lost it, whichever of the two the backend reads first', async () => {
  const allDay = backendByHand()
  await startsThe2030('06 BK 1002')
  await allDay.live('20:29:21')
  await listedAt('06 BK 1001', '20:29:30', a1Gate)

  const live = await sameFromARestart(allDay, '20:29:31')

  expect(the2030(live)).toMatchObject({ state: 'tracked', vehicle: '06 BK 1002' })
  const lostThe2030 = { lost: { line: 'purple', time: written('20:30:00') } }
  expect(live.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', ...lostThe2030, at: 'firstStop' }),
    { plate: '06 BK 1002' },
  ])
})

test('a vehicle whose start stands is neither waiting for its departure nor has lost it, also once its trip has ended: it started it', async () => {
  await record.listed('06 BK 1001', '20:22:00')
  await fixes('06 BK 1001', [
    ['20:27:10', mor(0)],
    ['20:27:30', mor(400)],
    // Past `a1Kapisi`'s 3rd stop, so its start confirms. Then it is in the garage, where its trip ends lost.
    ['20:28:30', mor(1300)],
    ['20:29:00', inGarage],
  ])
  const backend = backendByHand()

  // In the garage for over 2 min, before 3 min after the departure time: a waiting bus would be shown there.
  expect((await backend.live('20:31:30')).vehicles).toEqual([])

  await record.fix('06 BK 1001', '20:34:00', mor(500))

  const [lat, lng] = mor(500)
  expect((await backend.live('20:34:01')).vehicles).toEqual([
    { plate: '06 BK 1001', lat, lng, listedAt: written('20:22:00') },
  ])
})

test('a vehicle that starts another departure than the one its listing assigned it is no longer expected for that one', async () => {
  // Nearest `a1Kapisi`, so expected for the 19:00 Kahverengi and not for the 19:00 Lacivert.
  await listedAt('06 BK 1001', '18:52:00', a1Gate)
  await fixes('06 BK 1001', [
    ['18:53:00', mor(500)],
    ['18:57:50', sariKirmizi(7900)],
  ])
  const backend = backendByHand()
  const at1900 = async (clock: string) =>
    (await backend.live(clock)).departures.filter(({ time }) => time === written('19:00:00'))

  expect(await at1900('18:58:00')).toEqual([
    { line: 'brown', time: written('19:00:00'), state: 'notDeparted', expected: ['06 BK 1001'] },
    { line: 'blue', time: written('19:00:00'), state: 'notDeparted' },
  ])

  // It left `a1Kapisi` before a window opens there, and leaves `doguYurtlar` inside the 19:00 Lacivert's.
  await fixes('06 BK 1001', [['18:58:40', sariKirmizi(8300)]])

  expect(await at1900('18:59:00')).toEqual([
    { line: 'brown', time: written('19:00:00'), state: 'notDeparted' },
    expect.objectContaining({ line: 'blue', state: 'tracked', vehicle: '06 BK 1001' }),
  ])
  await record.fix('06 BK 1001', '19:00:00', sariKirmizi(8800))
  expect(await at1900('19:00:30')).toEqual([
    { line: 'brown', time: written('19:00:00'), state: 'ghostBus' },
    expect.objectContaining({ line: 'blue', state: 'tracked', vehicle: '06 BK 1001' }),
  ])
})

test('a new listing that assigns the departure its own vehicle has started loses it nothing: with that start taken back at the first stop, the vehicle is a waiting bus for it', async () => {
  await record.listed('06 BK 1001', '20:22:00')
  await fixes('06 BK 1001', [
    ['20:27:10', mor(0)],
    ['20:27:30', mor(400)],
  ])
  await record.unlisted('06 BK 1001', '20:27:40')
  // Listed again 2 min before the 20:30, back by `a1Kapisi`.
  await listedAt('06 BK 1001', '20:28:00', mor(50))
  const backend = backendByHand()

  const live = await backend.live('20:28:01')

  expect(the2030(live)).toEqual({
    line: 'purple',
    time: written('20:30:00'),
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  })
  expect(live.vehicles).toEqual([
    expect.objectContaining({ plate: '06 BK 1001', listedAt: written('20:28:00'), at: 'firstStop' }),
  ])
})

/**
 * A past tracked trip as the derivation leaves it: of the line with this id, on this service day, departing at
 * this HH:MM. `minutes` is how long after its departure time it departed its line's first stop and reached each
 * of the stops after it. `plate` is the vehicle that drove it. With `waits`, it departed each stop but the first
 * and the last that many seconds after it reached it, and with none it has no time there.
 */
async function pastTrip(
  day: string,
  line: string,
  clock: string,
  minutes: number[],
  plate = '06 BK 1001',
  waits?: number,
) {
  const departure = at(`${day} ${clock}:00`)
  const after = (minutes: number) => new Date(departure.getTime() + minutes * 60_000)
  const trip = { service_day: day, line, departure, status: 'tracked', plate }
  const [{ id }] = await db.sql`
    insert into trips ${db.sql({ ...trip, started_at: departure, finished_at: null, ended: 'lost' })}
    returning id`
  const { stops } = data.lines.find(({ id }) => id === line)!
  const passages = minutes.map((time, position) => ({
    trip_id: id,
    position,
    stop: stops[position],
    reached_at: position === 0 ? null : after(time),
    departed_at:
      position === 0
        ? after(time)
        : waits !== undefined && position < stops.length - 1
          ? after(time + waits / 60)
          : null,
  }))
  await db.sql`insert into stop_passages ${db.sql(passages)}`
}

/**
 * How long a past trip of Kahverengi took to each of the line's 12 stops, in minutes after its departure time:
 * it departed `a1Kapisi` 1 min after it, and reached each stop after that 2 min after the one before.
 */
const brownMinutes = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23]

/** The stop times those trips give a departure of Kahverengi, as the response writes them. */
const brownStopTimes = [60, 180, 300, 420, 540, 660, 780, 900, 1020, 1140, 1260, 1380]

/**
 * The departed times those trips give it at each stop but the first and the last, as the response writes them.
 * They have no time where a stop is departed, 40 m past it along the path, so it is read between where the stop
 * is reached and where the next one is: the 2nd stop, 943 m along, is departed 80 m into the 332 m to the 3rd,
 * reached 2 min later, so 180 + 120 × 80 / 332 s after the departure time.
 */
const brownDepartedTimes = [209, 336, 442, 566, 683, 818, 925, 1057, 1171, 1271]

/** The stop times it has from trips that took a minute longer to every stop. */
const slowerStopTimes = [120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320, 1440]

/** The departed times it has from those trips. */
const slowerDepartedTimes = brownDepartedTimes.map((time) => time + 60)

/**
 * Kahverengi's past trips, on two service days in semester: one on Monday 5 October, and this many on Tuesday
 * the 6th, a minute apart from 18:30. The replay scores Tuesday's, each against Monday's, and a line shows
 * estimates from 30 scored trips.
 */
async function brownTrips(onTuesday: number, minutes = brownMinutes, waits?: number) {
  await db.sql`delete from trips where line = 'brown' and status = 'tracked'`
  await pastTrip('2026-10-05', 'brown', '18:30', minutes, undefined, waits)
  for (let minute = 30; minute < 30 + onTuesday; minute++) {
    await pastTrip('2026-10-06', 'brown', `18:${minute}`, minutes, undefined, waits)
  }
}

/** A nightly run as the timer starts it at `clock`, with the files as committed. */
const nightlyRunAt = (clock: string) =>
  nightlyRun({ data, databaseUrl: db.url, now: () => DateTime.fromJSDate(at(clock)) })

/** Kahverengi's departures in a response, of those no vehicle has started. */
const ofBrown = ({ departures }: LiveResponse) =>
  departures.filter(
    (departure): departure is LiveUnstartedDeparture => departure.line === 'brown' && departure.state !== 'tracked',
  )

test("on a line whose estimates show, a departure no vehicle has started gives the likely time at each stop of its line's stop order, the last one too: the profile's median time to the stop, in seconds after its departure time", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()

  const live = await backend.live('08:00:00')

  expect(ofBrown(live)[0]).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'notDeparted',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  })
  // A line says that its estimates don't show only while that is so.
  expect(live.lines).toEqual({
    'yellow-red': { noEstimates: true },
    blue: { noEstimates: true },
    purple: { noEstimates: true },
    'gray-day': { noEstimates: true },
    'gray-night': { noEstimates: true },
  })
})

/**
 * The departed times Kahverengi's past trips give a departure, as the response writes them, when they waited
 * 30 s at each stop but the first and the last: half a minute after each of those stops' stop times.
 */
const waitingDepartedTimes = brownStopTimes.slice(1, -1).map((time) => time + 30)

test("on a line whose estimates show, a departure no vehicle has started gives the likely time it departs each stop but its line's first and last: the profile's median time to where the stop is departed, in seconds after its departure time, with no range, before its departure time and as a ghost bus", async () => {
  await brownTrips(30, brownMinutes, 30)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()

  expect(ofBrown(await backend.live('08:00:00'))[0]).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'notDeparted',
    stopTimes: brownStopTimes,
    departedTimes: waitingDepartedTimes,
  })
  expect(ofBrown(await backend.live('18:21:00'))[0]).toMatchObject({
    state: 'ghostBus',
    stopTimes: brownStopTimes,
    departedTimes: waitingDepartedTimes,
  })
})

test('a backend started with no finished nightly run learns of the first one on its next read, and loads history and the replay\'s results without a restart', async () => {
  await brownTrips(30)
  const backend = backendByHand()
  expect((await backend.live('08:00:00')).lines.brown).toEqual({ noEstimates: true })

  await nightlyRunAt('08:00:05')

  const live = await backend.live('08:00:06')
  expect(live.lines.brown).toBeUndefined()
  expect(ofBrown(live)[0]).toMatchObject({ time: written('18:20:00'), stopTimes: brownStopTimes })
})

test('a nightly run started by hand is picked up the same way: every stop time is counted again from the history it left, and today stays as it is', async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  await record.listed('06 DF 8064', '08:50:00')
  await record.fix('06 DF 8064', '08:50:00', a1Gate)
  const backend = backendByHand()
  const before = await backend.live('08:50:01')
  expect(ofBrown(before)[0]).toMatchObject({ stopTimes: brownStopTimes })

  // Past days derived again have every trip of Kahverengi a minute later at each stop.
  await brownTrips(
    30,
    brownMinutes.map((minutes) => minutes + 1),
  )
  await nightlyRun({
    data,
    databaseUrl: db.url,
    days: { first: '2026-09-01', last: '2026-09-01' },
    now: () => DateTime.fromJSDate(at('08:50:10')),
  })

  const after = await backend.live('08:50:11')
  expect(ofBrown(after).map(({ time, ...rest }) => rest)).toEqual(
    Array.from({ length: 6 }, () => ({
      line: 'brown',
      state: 'notDeparted',
      stopTimes: slowerStopTimes,
      departedTimes: slowerDepartedTimes,
    })),
  )
  // The rows of the record aren't read again: the vehicle is the one a read before the run brought.
  expect(after.vehicles).toEqual(before.vehicles)
  expect(after.vehicles).toHaveLength(1)
})

test("a line starts and stops showing estimates across a reload, as the replay's results say", async () => {
  // The replay scores 29 trips of Kahverengi in semester: one short of what it takes to start.
  await brownTrips(29)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()
  const brown = async (clock: string) => {
    const live = await backend.live(clock)
    return { line: live.lines.brown, stopTimes: ofBrown(live).map(({ stopTimes }) => stopTimes) }
  }
  const sixWith = (stopTimes: number[] | undefined) => Array.from({ length: 6 }, () => stopTimes)

  expect(await brown('08:00:00')).toEqual({ line: { noEstimates: true }, stopTimes: sixWith(undefined) })

  await brownTrips(30)
  await nightlyRunAt('08:00:10')
  expect(await brown('08:00:11')).toEqual({ line: undefined, stopTimes: sixWith(brownStopTimes) })

  // Once a line shows estimates it stops under 20 scored trips.
  await brownTrips(19)
  await nightlyRunAt('08:00:20')
  expect(await brown('08:00:21')).toEqual({ line: { noEstimates: true }, stopTimes: sixWith(undefined) })
})

/** From here on, until `back` is called or the test ends, Postgres can't read the replay's results. */
async function loseReplayResults() {
  await db.sql`alter table replay_results rename to replay_results_lost`
  const back = async () => {
    await db.sql`alter table if exists replay_results_lost rename to replay_results`
  }
  onTestFinished(back)
  return { back }
}

test("until history and the replay's results are loaded the backend answers \"not ready\", though it could read the record", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  const results = await loseReplayResults()
  const backend = backendByHand()

  expect(await backend.read('09:00:00')).toMatchObject({ successful: false })
  for (const path of ['/live', '/network', '/health']) {
    expect((await backend.ask('09:00:00', path)).status).toBe(503)
  }

  await results.back()
  expect(await backend.read('09:00:03')).toMatchObject({ successful: true })
  expect((await backend.ask('09:00:03', '/health')).status).toBe(200)
  expect(ofBrown(await backend.live('09:00:04'))[0]).toMatchObject({ stopTimes: brownStopTimes })
})

test("a backend that can't load what a newer nightly run left keeps what it has and goes on reading the record, and loads it on a later read", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()
  expect(ofBrown(await backend.live('08:50:00'))[0]).toMatchObject({ stopTimes: brownStopTimes })

  await brownTrips(
    30,
    brownMinutes.map((minutes) => minutes + 1),
  )
  await nightlyRunAt('08:50:10')
  const results = await loseReplayResults()
  await record.listed('06 DF 8064', '08:50:10')
  await record.fix('06 DF 8064', '08:50:10', a1Gate)
  await record.polled('08:50:11')

  expect(await backend.read('08:50:11')).toEqual({ successful: true, rows: 2, loadError: expect.anything() })
  const kept = await backend.served('08:50:11')
  expect(ofBrown(kept)[0]).toMatchObject({ stopTimes: brownStopTimes })
  expect(kept.vehicles).toEqual([expect.objectContaining({ plate: '06 DF 8064' })])

  await results.back()
  const loaded = await backend.live('08:50:14')
  expect(ofBrown(loaded)[0]).toMatchObject({ stopTimes: slowerStopTimes })
})

test('the backend holds the history of the last 189 days: a trip from before them is left out for a line and semester status with 8 trips in the 182 days a profile learns from', async () => {
  // 8 October is 189 days after 2 April.
  await pastTrip('2026-04-01', 'brown', '18:30', brownMinutes)
  await pastTrip('2026-04-02', 'brown', '18:30', brownMinutes)
  for (let minute = 30; minute < 38; minute++) await pastTrip('2026-09-29', 'brown', `18:${minute}`, brownMinutes)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()

  expect(await backend.read('08:00:00')).toEqual({
    successful: true,
    rows: 0,
    loaded: { run: 1, trips: 9, took: expect.any(Number) },
  })
})

test('a line and semester status with under 8 trips in the last 182 days gets all its history: its departures are estimated from trips older than 189 days', async () => {
  // Kahverengi's trips in semester are all of March, and Sarı-Kırmızı's of the last week of September.
  await pastTrip('2026-03-09', 'brown', '18:30', brownMinutes)
  for (let minute = 30; minute < 60; minute++) await pastTrip('2026-03-10', 'brown', `18:${minute}`, brownMinutes)
  await pastTrip('2026-03-09', 'yellow-red', '09:00', [1, 3, 5])
  for (let minute = 0; minute < 8; minute++) await pastTrip('2026-09-29', 'yellow-red', `09:0${minute}`, [1, 3, 5])
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()

  expect(await backend.read('08:00:00')).toMatchObject({ loaded: { trips: 31 + 8 } })
  expect(ofBrown(await backend.live('08:00:01'))[0]).toMatchObject({ stopTimes: brownStopTimes })
})

test('a departure with no profile has no stop times, on a line whose estimates show too', async () => {
  // The tables as no run leaves them: the results say that Kahverengi shows estimates, and no trip of it is held.
  const shows = { line: 'brown', in_semester: true, scored_trips: 30, estimates_show: true }
  await db.sql`insert into replay_results ${db.sql(shows)}`
  await db.sql`insert into nightly_runs (finished_at) values (${at('06:05:00')})`
  const backend = backendByHand()

  const live = await backend.live('08:00:00')

  expect(live.lines.brown).toBeUndefined()
  expect(ofBrown(live)[0]).toEqual({ line: 'brown', time: written('18:20:00'), state: 'notDeparted' })
})

test('a departure keeps its stop times as counted from its departure time once that time has passed, while it is due and as a ghost bus', async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  // Listed 5 min before the 18:20 by its first stop, `a1Kapisi`: its listing makes it expected for it.
  await record.listed('06 BK 1001', '18:15:00')
  await record.fix('06 BK 1001', '18:15:00', a1Gate)
  const backend = backendByHand()
  const the1820 = async (clock: string) => ofBrown(await backend.live(clock))[0]

  expect(await the1820('18:21:00')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'due',
    expected: ['06 BK 1001'],
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  })
  // Every past trip took the same time to each stop, so a ghost bus's range at each is no time wide.
  expect(await the1820('18:23:00')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'ghostBus',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
    ranges: brownStopTimes.map((time) => [time, time]),
  })
})

/** Sets the factors of a ghost bus's range on Kahverengi in semester: a run fits them on its scored trips. */
async function ghostFactorsOfBrown() {
  const factors = {
    ghost_f_low_up_to_10_min: 0.5,
    ghost_f_high_up_to_10_min: 2,
    ghost_f_low_beyond: 1.5,
    ghost_f_high_beyond: 3,
  }
  await db.sql`update replay_results set ${db.sql(factors)} where line = 'brown' and in_semester`
}

/**
 * The ranges those factors give a ghost bus of the 18:20 from the spread trips, in seconds after 18:20. Every
 * trip departed `a1Kapisi` a minute after its time, so its range is no time wide.
 */
const ghostRanges = [
  [60, 60],
  // Up to 10 min after the departure time: half the low side, and twice the high one.
  [168, 228],
  [276, 396],
  [384, 564],
  [492, 732],
  // Beyond: 1.5 times the low side, and 3 times the high one.
  [480, 1020],
  [564, 1212],
  [648, 1404],
  [732, 1596],
  [816, 1788],
  [900, 1980],
  [984, 2172],
]

test("a ghost bus gives the range at each stop of its line's stop order, the last one too, counted from its departure time: the spread of the past trips' times to the stop, scaled by the factors the last finished run left for a ghost bus on the line, by the horizon the stop's time is in after the departure time, whatever the time is now", async () => {
  await spreadBrownTrips()
  await nightlyRunAt('06:05:00')
  await ghostFactorsOfBrown()
  const backend = backendByHand()
  const the1820 = async (clock: string) => ofBrown(await backend.live(clock))[0]

  // A departure that hasn't departed has no range.
  expect(await the1820('18:19:59')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'notDeparted',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  })
  const ghostBus = {
    line: 'brown',
    time: written('18:20:00'),
    state: 'ghostBus',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  }
  expect(await the1820('18:20:00')).toEqual({ ...ghostBus, ranges: ghostRanges })
  // 18:32: the stop its profile puts 11 min into the trip is 1 min from now, and still beyond the 10 min.
  expect(await the1820('18:32:00')).toEqual({ ...ghostBus, ranges: ghostRanges })
})

test('a ghost bus is finished once even the late end of its range has it at its last stop, long after its window has closed, and leaves the response then', async () => {
  await spreadBrownTrips()
  await nightlyRunAt('06:05:00')
  await ghostFactorsOfBrown()
  const backend = backendByHand()
  const the1820s = async (clock: string) =>
    ofBrown(await backend.live(clock)).filter(({ time }) => time === written('18:20:00'))

  // Its window closed at 18:30. The late end of its range at `a1Kapisi2`, its last stop, is 2172 s after 18:20.
  expect(await the1820s('18:56:11')).toMatchObject([{ state: 'ghostBus' }])
  expect(await the1820s('18:56:12')).toEqual([])
})

test('a ghost bus with no range at its last stop is finished once the latest late end of its other ranges has passed', async () => {
  await spreadBrownTrips()
  // Only the 4 trips of 18:00 to 18:03 reached `a1Kapisi2`, the last stop: under the 5 a range takes.
  await db.sql`
    delete from stop_passages where position = 11 and trip_id in (
      select id from trips
      where line = 'brown' and departure not between ${at('2026-10-06 18:00:00')} and ${at('2026-10-06 18:03:00')}
    )`
  await nightlyRunAt('06:05:00')
  await ghostFactorsOfBrown()
  const backend = backendByHand()
  const the1820s = async (clock: string) =>
    ofBrown(await backend.live(clock)).filter(({ time }) => time === written('18:20:00'))

  // The 4 trips' median puts the bus at its last stop long before 18:53:00, where the range of the stop before
  // it ends: a row there would be cut short by it.
  const ranges = [...ghostRanges.slice(0, 11), null]
  expect(await the1820s('18:52:59')).toMatchObject([{ state: 'ghostBus', ranges }])
  expect(await the1820s('18:53:00')).toEqual([])
})

test("on a line whose estimates don't show, a ghost bus has no stop times and no ranges, and is finished at the late end of the range its profile gives it at its last stop all the same", async () => {
  await spreadBrownTrips()
  await nightlyRunAt('06:05:00')
  await ghostFactorsOfBrown()
  await db.sql`update replay_results set estimates_show = false where line = 'brown' and in_semester`
  const backend = backendByHand()
  const asked = async (clock: string) => {
    const live = await backend.live(clock)
    return { line: live.lines.brown, the1820s: ofBrown(live).filter(({ time }) => time === written('18:20:00')) }
  }

  const ghostBus = { line: 'brown', time: written('18:20:00'), state: 'ghostBus' }
  expect(await asked('18:56:11')).toEqual({ line: { noEstimates: true }, the1820s: [ghostBus] })
  expect((await asked('18:56:12')).the1820s).toEqual([])
})

test("at 06:00 the new service day's departures get their stop times from the history the backend holds", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  const backend = backendByHand()
  await backend.live('23:00:00')

  const live = await backend.live('+1 06:00:01')

  expect(ofBrown(live)[0]).toEqual({
    line: 'brown',
    time: written('+1 18:20:00'),
    state: 'notDeparted',
    stopTimes: brownStopTimes,
    departedTimes: brownDepartedTimes,
  })
  expect(live.lines.brown).toBeUndefined()
})

/** Kahverengi's path, from `a1Kapisi` round to it: 4.9 km, with its 2nd stop 943 m along. */
const brown = along('brown')

test("on a line whose estimates show, a tracked departure gives the likely time at each stop of its line's stop order, counted from its latest fix: the fix's time, and the profile's time from where the bus is to the stop", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    // A quarter of the way from where `a1Kapisi` is departed, 40 m along, to where the 2nd stop is reached, 903 m
    // along: the profile has a trip there 90 s after its departure time, and this one is there after 30.
    ['18:20:30', brown(255.75)],
  ])
  const backend = backendByHand()

  expect(await departureAt(backend, '18:20:31', 'brown', '18:20')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1002',
    fix: { place: 256, time: written('18:20:30') },
    // A minute before the profile's time at every stop ahead, and the fix's time at the one it is past.
    stopTimes: [30, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320],
  })
})

test("a tracked departure gives the likely time it departs each stop but its line's first and last, counted from its latest fix as its stop times are, and a ghost bus that lost its tracking keeps those of its last fix", async () => {
  await brownTrips(30, brownMinutes, 30)
  await nightlyRunAt('06:05:00')
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    // As in the test before: where the profile has a trip 90 s after its departure time, 30 s after it.
    ['18:20:30', brown(255.75)],
  ])
  const backend = backendByHand()

  // A minute before the profile's time at every stop.
  const departedTimes = waitingDepartedTimes.map((time) => time - 60)
  expect(await departureAt(backend, '18:20:31', 'brown', '18:20')).toMatchObject({ state: 'tracked', departedTimes })
  expect(await departureAt(backend, '18:21:31', 'brown', '18:20')).toMatchObject({ state: 'ghostBus', departedTimes })
})

/**
 * Kahverengi's past trips as `brownTrips(30)` has them, each waiting at every stop but the first and the last:
 * Monday's 40 s, and Tuesday's 4 s for each minute after 18:30. The 18:20's profile has Monday's and Tuesday's
 * from 18:30 to 18:50, which wait 40 s and 0, 4, … 80 s: 40 s by their median.
 */
async function waitingBrownTrips() {
  await db.sql`delete from trips where line = 'brown' and status = 'tracked'`
  await pastTrip('2026-10-05', 'brown', '18:30', brownMinutes, undefined, 40)
  for (let minute = 30; minute < 60; minute++) {
    await pastTrip('2026-10-06', 'brown', `18:${minute}`, brownMinutes, undefined, 4 * (minute - 30))
  }
}

/** Where Kahverengi's 2nd stop, `iibf`, is along its path, in metres. */
const iibf = data.lines.find(({ id }) => id === 'brown')!.places[1]

/**
 * A vehicle that starts the 18:20 Kahverengi and drives to `iibf`: it reaches the stop, 40 m before it, at
 * 18:21:40, 100 s after the departure time, between a fix 40 m before that and one on the stop. Its pace is 1:
 * that is 2 min of the profile's time.
 */
async function drivesToIibf(plate: string) {
  await record.listed(plate, '18:12:00')
  await fixes(plate, [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
    ['18:21:00', brown(560)],
    ['18:21:30', brown(iibf - 80)],
    ['18:21:50', brown(iibf)],
  ])
}

/**
 * The 18:20's times from a fix on `iibf` at `after` s past its departure time, as the response writes them: the
 * fix's time at the two stops it has reached, `departsIibf` at `iibf`, and the profile's times `by` s off at each
 * stop after it. The profile reaches each stop at its `brownStopTimes` and departs it 40 s later.
 */
const fromIibf = (after: number, departsIibf: number, by: number) => ({
  stopTimes: [after, after, ...brownStopTimes.slice(2).map((time) => time + by)],
  departedTimes: [departsIibf, ...brownStopTimes.slice(2, -1).map((time) => time + 40 + by)],
})

test("a tracked bus whose latest fix is at 0 km/h on a stop departs it when the past trips that waited there longer than it has did: its reached time plus their 70th percentile, and every stop after it moves by as much, ranges included", async () => {
  await waitingBrownTrips()
  await nightlyRunAt('06:05:00')
  await drivesToIibf('06 BK 1002')
  // 42 s after it reached the stop. 10 past trips waited longer, 44 to 80 s: their 70th percentile is 69.2 s.
  await fixes('06 BK 1002', [['18:22:22', brown(iibf), 0]])
  const backend = backendByHand()

  // It departs `iibf` 169.2 s after the departure time. By the profile alone, from half way through the 40 s the
  // stop takes, it departs at 142 + 20 s and reaches the stops after 58 s before the profile: now 50.8 s before.
  const times = fromIibf(142, 169, -51)
  expect(await departureAt(backend, '18:22:23', 'brown', '18:20')).toMatchObject({
    state: 'tracked',
    fix: { place: Math.round(iibf), time: written('18:22:22') },
    ...times,
    // Every past trip took the same time from `iibf` to each stop after it, so each range is no time wide.
    ranges: [null, null, ...times.stopTimes.slice(2).map((time) => [time, time])],
  })
  // A ghost bus that lost its tracking keeps them.
  expect(await departureAt(backend, '18:23:23', 'brown', '18:20')).toMatchObject({ state: 'ghostBus', ...times })
})

test('with fewer than 5 past trips that waited longer, a bus at 0 km/h on a stop departs it when a pin that departs 10 s past the fix, from where it waits, is 40 m past the stop, at the speed of the stretch after', async () => {
  await waitingBrownTrips()
  await nightlyRunAt('06:05:00')
  await drivesToIibf('06 BK 1002')
  // 70 s after it reached the stop, 10 m past it: 3 past trips waited longer, 72 to 80 s.
  await fixes('06 BK 1002', [['18:22:50', brown(iibf + 10), 0]])
  const backend = backendByHand()

  // Its pin waits where the fix is, and departs at 180 s. By the profile, from 50 m into the stop's 80 m, the bus
  // departs it at 170 + 15 s and reaches `rektorluk` at 170 + 95 s: the 252 m between take 80 s, so the 30 m to
  // where the stop is departed take 9.5 s. It departs at 189.5 s, 4.5 s after the profile has it, which reaches
  // the stops after 35 s early.
  expect(await departureAt(backend, '18:22:51', 'brown', '18:20')).toMatchObject(fromIibf(170, 190, -30))
})

test('a latest fix with no speed, one that moves, and one at 0 km/h outside a stop’s 80 m or past where it is departed keep the times the profile gives from the fix', async () => {
  await waitingBrownTrips()
  await nightlyRunAt('06:05:00')
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
    ['18:21:00', brown(560)],
    // 40 m before where `iibf` is reached, in a queue.
    ['18:21:30', brown(iibf - 80), 0],
  ])
  const backend = backendByHand()

  // The profile has the bus there 174.4 s after the departure time: it departs `iibf` 45.6 s on, and reaches the
  // stops 84.4 s before the profile's times.
  expect(await departureAt(backend, '18:21:31', 'brown', '18:20')).toMatchObject({
    stopTimes: [90, ...brownStopTimes.slice(1).map((time) => time - 84)],
    departedTimes: brownStopTimes.slice(1, -1).map((time) => time + 40 - 84),
  })

  // On the stop, half way through the 40 s the profile takes there: it departs it 20 s on. With no speed, and
  // then moving.
  await fixes('06 BK 1002', [['18:21:50', brown(iibf)]])
  expect(await departureAt(backend, '18:21:51', 'brown', '18:20')).toMatchObject(fromIibf(110, 130, -90))
  await fixes('06 BK 1002', [['18:22:00', brown(iibf), 12]])
  expect(await departureAt(backend, '18:22:01', 'brown', '18:20')).toMatchObject(fromIibf(120, 140, -80))

  // 17 m past where the stop is departed: the profile has the bus there 225.4 s after the departure time.
  await fixes('06 BK 1002', [['18:22:10', brown(iibf + 57), 0]])
  expect(await departureAt(backend, '18:22:11', 'brown', '18:20')).toMatchObject(fromIibf(130, 130, -95))
})

test('a bus at 0 km/h on a stop that the profile has departing it later than a pin held 10 s past the fix keeps the profile’s times', async () => {
  await waitingBrownTrips()
  await nightlyRunAt('06:05:00')
  await record.listed('06 BK 1002', '18:12:00')
  // It stops 2 m into the stop's 80 m, which it reaches at about 18:21:39.5, and stands there for 90 s: longer
  // than any past trip waited.
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
    ['18:21:00', brown(560)],
    ['18:21:30', brown(iibf - 80)],
    ['18:21:40', brown(iibf - 38)],
    ['18:23:10', brown(iibf - 38), 0],
  ])
  const backend = backendByHand()

  // By the profile, from 1 s into the stop, it departs at 190 + 39 s and reaches `rektorluk` 80 s later. A pin
  // departing 10 s past the fix would be 40 m past the stop at 200 + 12.7 s.
  expect(await departureAt(backend, '18:23:11', 'brown', '18:20')).toMatchObject(fromIibf(190, 229, 9))
})

/** A tracked departure of a line, as the response at `clock` has it after a read of the record then. */
const trackedAt = async (backend: ReturnType<typeof backendByHand>, clock: string, line: string, time: string) => {
  const departure = await departureAt(backend, clock, line, time)
  if (departure?.state !== 'tracked') throw new Error(`the ${time} isn't tracked at ${clock}`)
  return departure
}

/**
 * The pace a tracked departure's stop times are counted at, read off its 6th to 12th stops, which the profiles
 * these tests make put 2 min apart each.
 */
const paceOf = ({ stopTimes }: { stopTimes?: number[] }) => (stopTimes![11] - stopTimes![5]) / (6 * 120)

test("a tracked departure's stop times are counted at its vehicle's pace, which reads the trip's stop passages so far once they cover 5 min of the profile's time", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  // It is first seen 100 m along, so it has no time at `a1Kapisi`, and passes where the next 3 stops are reached,
  // 903 m, 1235 m and 1505 m along, a minute apart: in half the profile's 2 min.
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:19:20', brown(100)],
    ['18:20:00', brown(904)],
    ['18:21:00', brown(1236)],
    ['18:22:00', brown(1506)],
  ])
  const backend = backendByHand()

  // 4 min of the profile's time read: the pace is 1 until it is 5.
  const before = await trackedAt(backend, '18:22:01', 'brown', '18:20')
  expect(before.stopTimes!.slice(4)).toEqual([240, 360, 480, 600, 720, 840, 960, 1080])

  // Where the 5th stop is reached, 1938 m along, in a minute again: 6 min read, driven in 3.
  await record.fix('06 BK 1002', '18:23:00', brown(1939))

  // Its pairs weigh 350.4 s of profile time, the older ones less, and took half of it. Drawn 10 min towards a
  // prior of 1, that is (175.2 + 600) / (350.4 + 600).
  const after = await trackedAt(backend, '18:23:01', 'brown', '18:20')
  expect(paceOf(after)).toBeCloseTo(0.816, 2)
  expect(after.stopTimes![5]).toBe(180 + 98)
})

/** How long a past trip of Mor took to each of the line's 25 stops, in minutes: as Kahverengi's, 2 min apart. */
const morMinutes = Array.from({ length: 25 }, (_, position) => 1 + 2 * position)

test("the pace reads the vehicle's earlier trips that service day too, on any line: a trip that has no stop passage yet is counted at the pace of the one before it", async () => {
  // Mor shows estimates, and Kahverengi has a profile.
  await pastTrip('2026-10-05', 'brown', '20:00', brownMinutes)
  await pastTrip('2026-10-05', 'purple', '20:30', morMinutes)
  for (let minute = 30; minute < 60; minute++) await pastTrip('2026-10-06', 'purple', `20:${minute}`, morMinutes)
  await nightlyRunAt('06:05:00')
  // The 20:00 Kahverengi, as in the test before: 6 min of its profile's time in 3, to where its 5th stop is
  // reached. It arrives 7 min later, which its profile has at 14.
  await record.listed('06 BK 1002', '19:52:00')
  await fixes('06 BK 1002', [
    ['19:59:20', brown(100)],
    ['20:00:00', brown(904)],
    ['20:01:00', brown(1236)],
    ['20:02:00', brown(1506)],
    ['20:03:00', brown(1939)],
    ['20:10:00', brown(-100)],
    // It leaves `a1Kapisi` again inside the 20:30 Mor's window.
    ['20:27:30', mor(100)],
    ['20:28:00', mor(904)],
  ])
  const backend = backendByHand()

  const the2030 = await trackedAt(backend, '20:28:01', 'purple', '20:30')

  // Those pairs ended 18 min to 28 min ago, and weigh 750.8 s of profile time for it: (375.4 + 600) / (750.8 + 600).
  expect(the2030.stopTimes).toHaveLength(25)
  expect(paceOf(the2030)).toBeCloseTo(0.722, 2)
})

test("the pace is drawn towards its prior, the vehicle's pace on the line over the 7 service days before, and a trip with no stop passage yet is counted at it", async () => {
  await brownTrips(30)
  // Twice the profile's time between every two stops: on Tuesday, and 8 days ago, which is not read. Each has
  // a profile of the usual times.
  const slow = brownMinutes.map((minutes) => 2 * minutes - 1)
  await pastTrip('2026-10-06', 'brown', '18:20', slow, '06 BK 1002')
  await pastTrip('2026-09-29', 'brown', '18:20', brownMinutes)
  await pastTrip('2026-09-30', 'brown', '18:20', slow, '06 BK 1002')
  await nightlyRunAt('06:05:00')
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:19:20', brown(100)],
    ['18:20:00', brown(904)],
  ])
  const backend = backendByHand()

  const the1820 = await trackedAt(backend, '18:20:01', 'brown', '18:20')

  // Tuesday's 11 pairs took 44 min of the profile's 22, and the prior is drawn 30 min towards 1:
  // (44 + 30) / (22 + 30).
  expect(paceOf(the1820)).toBeCloseTo(1.423, 2)
})

/**
 * Kahverengi's past trips with their times spread: Monday's takes the usual 2 min from stop to stop, and
 * Tuesday's 30, within half an hour of the 18:20, take 0.8, 0.9, 1, 1.1 and 1.2 times that, 6 trips each. So
 * to the stop 2k min on by the median, the trips' 10th percentile is 24k s under the median and their 90th
 * 24k s over it.
 */
async function spreadBrownTrips(waitsOf?: (minute: number) => number) {
  await db.sql`delete from trips where line = 'brown'`
  await pastTrip('2026-10-05', 'brown', '18:30', brownMinutes, undefined, waitsOf?.(30))
  for (let minute = 0; minute < 30; minute++) {
    const times = 0.8 + 0.1 * (minute % 5)
    await pastTrip(
      '2026-10-06',
      'brown',
      `18:${String(minute).padStart(2, '0')}`,
      brownMinutes.map((_, position) => 1 + 2 * position * times),
      undefined,
      waitsOf?.(minute),
    )
  }
}

/**
 * Sets the factors of a tracked bus's range on Kahverengi in semester. A run fits them on the arrivals of
 * tracked trips with fixes, which the spread trips have none of.
 */
async function trackedFactorsOfBrown() {
  const factors = {
    tracked_f_low_up_to_10_min: 0.5,
    tracked_f_high_up_to_10_min: 2,
    tracked_f_low_beyond: 1.5,
    tracked_f_high_beyond: 3,
  }
  await db.sql`update replay_results set ${db.sql(factors)} where line = 'brown' and in_semester`
}

test("a tracked departure gives the range at each stop ahead: the spread of the past trips' times from its latest known stop passage, scaled by the factors the last finished run left for the line, its semester status and the estimate's horizon", async () => {
  await spreadBrownTrips()
  await nightlyRunAt('06:05:00')
  await trackedFactorsOfBrown()
  await record.listed('06 BK 1002', '18:12:00')
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
  ])
  const backend = backendByHand()

  // Its latest known stop passage is `a1Kapisi`, departed, which the spreads to the stops ahead are counted from.
  expect(await departureAt(backend, '18:20:31', 'brown', '18:20')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'tracked',
    vehicle: '06 BK 1002',
    startedAt: written('18:20:30'),
    fix: { place: 256, time: written('18:20:30') },
    stopTimes: [30, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320],
    // A minute before the profile's departed times, to the nearest second: the fix is a little past 90 s.
    departedTimes: [149, 275, 382, 506, 623, 758, 865, 997, 1111, 1211],
    ranges: [
      // `a1Kapisi` isn't ahead.
      null,
      // Up to 10 min ahead of the fix: half the low side, and twice the high one.
      [108, 168],
      [216, 336],
      [324, 504],
      [432, 672],
      [540, 840],
      // Beyond: 1.5 times the low side, and 3 times the high one.
      [504, 1152],
      [588, 1344],
      [672, 1536],
      [756, 1728],
      [840, 1920],
      [924, 2112],
    ],
  })
})

test("a bus at 0 km/h on a stop moves each range after it with its estimate, unchanged in width: its factors stay those of the horizon the profile's estimate is in", async () => {
  // As in the test before, and waiting at every stop but the first and the last: Tuesday's trips 4 s for each
  // minute after 18:00, and Monday's 120 s.
  await spreadBrownTrips((minute) => 4 * minute)
  await nightlyRunAt('06:05:00')
  await trackedFactorsOfBrown()
  await record.listed('06 BK 1002', '18:12:00')
  // It reaches `iibf` at 18:21:40, and stands on it 10 s later. 28 past trips waited longer, 12 to 120 s, 87.6 s
  // by their 70th percentile.
  await fixes('06 BK 1002', [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
    ['18:21:00', brown(560)],
    ['18:21:30', brown(iibf - 80)],
    ['18:21:50', brown(iibf), 0],
  ])
  const backend = backendByHand()

  // It departs `iibf` at 187.6 s, 47.6 s after the profile has it from half way through the stop. The profile's
  // range at each stop after is counted from `iibf`'s passage and moved by as much. The 7th stop's estimate is
  // 570 s past the fix by the profile, and 617.6 s once moved: its range keeps the factors of up to 10 min.
  expect(await departureAt(backend, '18:21:51', 'brown', '18:20')).toMatchObject({
    stopTimes: [110, 110, 248, 368, 488, 608, 728, 848, 968, 1088, 1208, 1328],
    ranges: [
      null,
      null,
      [236, 296],
      [344, 464],
      [452, 632],
      [560, 800],
      [668, 968],
      [632, 1280],
      [716, 1472],
      [800, 1664],
      [884, 1856],
      [968, 2048],
    ],
  })
})

/**
 * A vehicle on the 18:20 Kahverengi, whose departure has the ranges of the test before: its last fix is at
 * 18:20:30, and the late end of its range at the line's last stop is 2,112 s after 18:20.
 */
async function tracksThe1820(plate: string) {
  await spreadBrownTrips()
  await nightlyRunAt('06:05:00')
  await trackedFactorsOfBrown()
  await record.listed(plate, '18:12:00')
  await fixes(plate, [
    ['18:20:00', brown(0)],
    ['18:20:30', brown(255.75)],
  ])
}

test('a ghost bus that lost its tracking has the stop times its tracked departure had at its last fix, each with its range as it was then, and is finished once even the late end of its range has it at its last stop', async () => {
  await tracksThe1820('06 BK 1002')
  const backend = backendByHand()
  const tracked = await trackedAt(backend, '18:20:31', 'brown', '18:20')
  expect(tracked.ranges!.at(-1)).toEqual([924, 2112])

  // A backend started then has the same.
  const ghost = departureIn(await sameFromARestart(backend, '18:21:31'), 'brown', '18:20')

  expect(ghost).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'ghostBus',
    fix: { place: 256, time: written('18:20:30') },
    stopTimes: tracked.stopTimes,
    departedTimes: tracked.departedTimes,
    ranges: tracked.ranges,
  })
  // 2,112 s after 18:20.
  expect(await departureAt(backend, '18:55:11', 'brown', '18:20')).toEqual(ghost)
  expect(await departureAt(backend, '18:55:12', 'brown', '18:20')).toBeUndefined()
})

test("on a line whose estimates don't show, a ghost bus that lost its tracking has no stop times, and is finished by the range its tracked departure had at its last fix all the same", async () => {
  await tracksThe1820('06 BK 1002')
  await db.sql`update replay_results set estimates_show = false where line = 'brown'`
  const backend = backendByHand()
  expect((await backend.live('18:20:31')).lines.brown).toEqual({ noEstimates: true })

  const ghost = await departureAt(backend, '18:21:31', 'brown', '18:20')

  expect(ghost).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'ghostBus',
    fix: { place: 256, time: written('18:20:30') },
  })
  // As where they show: 2,112 s after 18:20, the late end of its range at the last stop. One that never started
  // is finished 1,644 s after it.
  expect(await departureAt(backend, '18:55:11', 'brown', '18:20')).toEqual(ghost)
  expect(await departureAt(backend, '18:55:12', 'brown', '18:20')).toBeUndefined()
})

test('a tracked departure is a ghost bus from when its listing closes. Listed again within 15 min of that, ahead on its line\'s path and before arriving, the trip resumes, tracked', async () => {
  await tracksThe1820('06 BK 1002')
  const backend = backendByHand()
  const tracked = await trackedAt(backend, '18:20:31', 'brown', '18:20')

  await record.unlisted('06 BK 1002', '18:20:40')

  const lost = await backend.live('18:20:41')
  expect(lost.vehicles).toEqual([])
  expect(departureIn(lost, 'brown', '18:20')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'ghostBus',
    fix: { place: 256, time: written('18:20:30') },
    stopTimes: tracked.stopTimes,
    departedTimes: tracked.departedTimes,
    ranges: tracked.ranges,
  })

  await record.listed('06 BK 1002', '18:35:40')
  await record.fix('06 BK 1002', '18:35:40', brown(3000))

  const resumed = await backend.live('18:35:41')
  expect(resumed.vehicles).toEqual([{ plate: '06 BK 1002' }])
  expect(departureIn(resumed, 'brown', '18:20')).toMatchObject({
    state: 'tracked',
    vehicle: '06 BK 1002',
    startedAt: written('18:20:30'),
    fix: { place: 3000, time: written('18:35:40') },
  })
})

test.for([
  { where: 'in the garage', listed: '18:25:00', asked: '18:25:01', place: inGarage },
  { where: "a second too late, though ahead on its line's path", listed: '18:35:41', asked: '18:35:42', place: brown(3000) },
])('a ghost bus that lost its tracking goes once its vehicle is listed anywhere else, $where: its trip is over', async ({
  listed,
  asked,
  place,
}) => {
  await tracksThe1820('06 BK 1002')
  const backend = backendByHand()
  await backend.live('18:20:31')
  await record.unlisted('06 BK 1002', '18:20:40')
  expect(departureIn(await backend.live('18:20:41'), 'brown', '18:20')).toMatchObject({ state: 'ghostBus' })

  await listedAt('06 BK 1002', listed, place)

  expect(departureIn(await backend.live(asked), 'brown', '18:20')).toBeUndefined()
})

/** A vehicle that starts the 18:20 Kahverengi and passes where its next 4 stops are reached, a minute apart. */
async function drivesThe1820(plate: string) {
  await record.listed(plate, '18:12:00')
  await fixes(plate, [
    ['18:19:20', brown(100)],
    ['18:20:00', brown(904)],
    ['18:21:00', brown(1236)],
    ['18:22:00', brown(1506)],
    ['18:23:00', brown(1939)],
  ])
}

test("on a line whose estimates don't show, a tracked departure has no stop times and no ranges, though it has a profile", async () => {
  // One scored trip short of what it takes to show.
  await brownTrips(29)
  await nightlyRunAt('06:05:00')
  await drivesThe1820('06 BK 1002')
  const backend = backendByHand()

  const live = await backend.live('18:23:01')

  expect(live.lines.brown).toEqual({ noEstimates: true })
  expect(live.departures.find(({ state }) => state === 'tracked')).toEqual({
    line: 'brown',
    time: written('18:20:00'),
    state: 'tracked',
    vehicle: '06 BK 1002',
    startedAt: written('18:20:00'),
    fix: { place: 1939, time: written('18:23:00') },
  })
})

test('a backend started mid-trip gives the same estimates as one that ran all day: the stop times and ranges of each fix, from the same pace', async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  const allDay = backendByHand()
  await allDay.live('18:00:00')
  await drivesThe1820('06 BK 1002')
  await allDay.live('18:22:30')

  const midTrip = await sameFromARestart(allDay, '18:23:01')

  const the1820 = midTrip.departures.find(({ state }) => state === 'tracked')!
  expect(paceOf(the1820)).toBeCloseTo(0.816, 2)

  await record.fix('06 BK 1002', '18:23:30', brown(2100))
  const later = await sameFromARestart(allDay, '18:23:31')
  expect(later.departures.find(({ state }) => state === 'tracked')).not.toEqual(the1820)
})

test("a tracked departure's estimates are made once per fix: the response is the same until the next one, as the clock moves on", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  await drivesThe1820('06 BK 1002')
  const backend = backendByHand()
  const atTheFix = await backend.live('18:23:01')
  const { etag } = await backend.served('18:23:01')

  // Polls go on, and bring no new fix.
  const later = await backend.live('18:23:09')

  expect(later).toEqual(atTheFix)
  expect((await backend.ask('18:23:09')).headers.get('ETag')).toBe(etag)
})

test("a newer nightly run is taken mid-trip: a tracked departure's estimates are counted again from the history it left, with no new fix", async () => {
  await brownTrips(30)
  await nightlyRunAt('06:05:00')
  await drivesThe1820('06 BK 1002')
  const backend = backendByHand()
  expect(paceOf(await trackedAt(backend, '18:23:01', 'brown', '18:20'))).toBeCloseTo(0.816, 2)

  // Past days derived again have Kahverengi's trips 3 min from stop to stop.
  await brownTrips(
    30,
    brownMinutes.map((minutes) => 1 + 1.5 * (minutes - 1)),
  )
  await nightlyRunAt('18:23:05')

  // Its pairs weigh 1.5 times as much and took a third of it: (175.2 + 600) / (525.6 + 600), of 3 min a stop.
  const recounted = await trackedAt(backend, '18:23:06', 'brown', '18:20')
  expect(recounted.fix).toEqual({ place: 1939, time: written('18:23:00') })
  expect(paceOf(recounted)).toBeCloseTo(0.689 * 1.5, 2)
})

/** A recorded trip of Mor: the 23:10 of Wednesday 5 November 2025, from 9 min before its vehicle left `a1Kapisi`. */
const recorded = JSON.parse(
  readFileSync(join(import.meta.dirname, 'projection', 'test-traces', 'loop-again.json'), 'utf8'),
) as { fixes: { time: string; lat: number; lng: number }[] }

test("a recorded trip fed through the backend one fix at a time gets, at each fix, the estimates the replay makes of the trip at that fix once the day is derived: the same stop times, and ranges of the same spreads and pace, and so does its vehicle's next trip that service day", async () => {
  // Mor's history: 8 trips around the 23:10 on each of 5 service days in semester, which take 0.8 to 1.15
  // times 2 min from stop to stop. The recorded vehicle drove every other one, so its pace has a prior.
  for (const day of ['2025-10-27', '2025-10-28', '2025-10-30', '2025-10-31', '2025-11-03']) {
    for (let trip = 0; trip < 8; trip++) {
      const minutes = morMinutes.map((_, position) => 1 + 2 * position * (0.8 + 0.05 * trip))
      await pastTrip(day, 'purple', `22:${40 + 2 * trip}`, minutes, trip % 2 ? '06 BK 1001' : '06 BK 1002')
    }
  }
  await nightlyRunAt('2025-11-05 06:05:00')
  const factors = { upTo10Min: { low: 0.5, high: 2 }, beyond: { low: 1.5, high: 3 } }
  await db.sql`
    update replay_results set ${db.sql({
      tracked_f_low_up_to_10_min: factors.upTo10Min.low,
      tracked_f_high_up_to_10_min: factors.upTo10Min.high,
      tracked_f_low_beyond: factors.beyond.low,
      tracked_f_high_beyond: factors.beyond.high,
    })}
    where line = 'purple' and in_semester`
  const backend = backendByHand()

  /**
   * The vehicle drives the recorded fixes `earlier` min before they were, fed one at a time. Gives what the
   * backend served of its trip at each: the fix it counts from, as seconds after the departure time, the stop
   * times and the ranges.
   */
  const drives = async (earlier: number) => {
    const clockOf = (time: string) =>
      DateTime.fromISO(time, { setZone: true }).minus({ minutes: earlier }).toFormat('yyyy-MM-dd HH:mm:ss')
    const served = new Map<number, Pick<LiveTrackedDeparture, 'stopTimes' | 'ranges'> & { fix: unknown }>()
    await record.listed('06 BK 1002', clockOf(recorded.fixes[0].time))
    for (const { time, lat, lng } of recorded.fixes) {
      await record.fix('06 BK 1002', clockOf(time), [lat, lng])
      const { departures } = await backend.live(clockOf(time))
      const tracked = departures.find(
        (departure): departure is LiveTrackedDeparture => departure.line === 'purple' && departure.state === 'tracked',
      )
      if (!tracked) continue
      const { fix, stopTimes, ranges } = tracked
      const after = (Date.parse(fix.time) - Date.parse(tracked.time)) / 1000
      served.set(after, { fix: { place: fix.place, after }, stopTimes, ranges })
    }
    await record.unlisted('06 BK 1002', clockOf(recorded.fixes.at(-1)!.time))
    return [...served.values()]
  }
  // The recorded trip is the 23:10. The vehicle drives the 21:50 the same way before it: its pace on the 23:10
  // reads that trip too.
  const servedOfThe2150 = await drives(80)
  const servedOfThe2310 = await drives(0)

  // The night after, the day is derived from the record and replayed.
  await nightlyRunAt('2025-11-06 06:05:00')
  const replayed: Replayed[] = []
  await db.sql.begin((tx) =>
    replay(tx, data, '2025-11-06', (made) => {
      if (made.trip.serviceDay === '2025-11-05') replayed.push(made)
    }),
  )

  const whole = ({ from, to }: { from: number; to: number }) => [Math.round(from), Math.round(to)]
  /** The estimates the replay made of the day's trip of a departure time, at each of its fixes. */
  const replayedOf = (time: string) => {
    const { seconds } = ServiceTime.fromFormat(time, 'HH:mm')!
    return replayed.filter(({ trip }) => trip.time.seconds === seconds)
  }
  for (const [time, served] of [['21:50', servedOfThe2150], ['23:10', servedOfThe2310]] as const) {
    const asServed = replayedOf(time).map(({ fix, pace, stopTimes, spreads }) => ({
      fix: { place: Math.round(fix.s), after: fix.after },
      stopTimes: stopTimes.map(Math.round),
      ranges: spreads.map((spread, position) => {
        const estimate = stopTimes[position]
        const scaled = factors[horizonOf(estimate - fix.after)]
        return spread ? whole(rangeOf({ estimate, spread, factors: scaled, pace, now: fix.after })) : null
      }),
    }))
    expect(asServed.length).toBeGreaterThan(80)
    // The fix the trip ended on is the one the backend never served it from.
    expect(asServed.slice(0, -1)).toEqual(served)
    expect(asServed.some(({ ranges }) => ranges.filter(Boolean).length > 10)).toBe(true)
  }
  // The vehicle drives both faster than the history, and the estimates say so from the stop passages on.
  expect(replayedOf('21:50').at(-2)!.pace).toBeLessThan(0.95)
  expect(replayedOf('23:10').at(-2)!.pace).toBeLessThan(0.95)
  // Two trips of 108 fixes and a replay, which can take over 5 s when every test file runs at once.
}, 15_000)

/** What a response says of the Sarı-Kırmızı at an HH:MM. */
const sariKirmiziAt = ({ departures }: LiveResponse, time: string) =>
  departures.find((departure) => departure.line === 'yellow-red' && departure.time === written(`${time}:00`))

/** The departures of a response that name an expected vehicle, each as its line and its time, an HH:MM. */
const expecting = ({ departures }: LiveResponse) =>
  departures.flatMap((departure) =>
    'expected' in departure ? [`${departure.line} ${departure.time.slice(11, 16)}: ${departure.expected}`] : [],
  )

/** A vehicle's fix at an HH:MM:SS that has it back within 200 m of `a2Metro`: its Sarı-Kırmızı trip arrives. */
const arrives = (plate: string, clock: string) => record.fix(plate, clock, sariKirmizi(-100))

test('a vehicle on a trip is expected for nothing: no later departure of its line names it, and the next is a ghost bus at its time', async () => {
  await drivesThe0900('06 BK 1001')
  const backend = backendByHand()

  const onItsTrip = await backend.live('08:59:41')
  expect(sariKirmiziAt(onItsTrip, '09:00')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })
  expect(expecting(onItsTrip)).toEqual([])
  expect(onItsTrip.vehicles).toEqual([{ plate: '06 BK 1001' }])

  const atTheNext = await backend.live('09:20:30')
  expect(sariKirmiziAt(atTheNext, '09:20')).toEqual({
    line: 'yellow-red',
    time: written('09:20:00'),
    state: 'ghostBus',
  })
})

test('a listing that opens while its vehicle is on a trip assigns nothing: with its trip going on, the vehicle is expected for nothing', async () => {
  await drivesThe0900('06 BK 1001')
  await record.unlisted('06 BK 1001', '09:10:00')
  // The 09:20 is due 8 min after this listing opens, which would assign it to a vehicle on no trip.
  await record.listed('06 BK 1001', '09:12:00')
  // Ahead on its line's path, so its trip goes on.
  await record.fix('06 BK 1001', '09:12:20', sariKirmizi(5000))
  const backend = backendByHand()

  const live = await backend.live('09:12:21')

  expect(sariKirmiziAt(live, '09:00')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })
  expect(expecting(live)).toEqual([])
})

test('a vehicle that is back is expected for the first departure from the first stop it is nearest, whatever the line', async () => {
  // Nearest `a1Kapisi`, so expected for the 20:00 Kahverengi and not for the 20:00 Lacivert.
  await listedAt('06 BK 1001', '19:52:00', a1Gate)
  await fixes('06 BK 1001', [
    ['19:59:20', brown(0)],
    ['20:00:00', brown(400)],
    // Past Kahverengi's 3rd stop, 1275 m along.
    ['20:00:40', brown(1300)],
    ['20:12:00', brown(-300)],
  ])
  const backend = backendByHand()
  // Kahverengi's last departure of the day: on its trip the vehicle is expected for nothing.
  const onItsTrip = await backend.live('20:12:01')
  expect(expecting(onItsTrip)).toEqual([])
  expect(onItsTrip.vehicles).toEqual([{ plate: '06 BK 1001' }])

  await record.fix('06 BK 1001', '20:12:20', brown(-100))

  const back = await backend.live('20:12:21')
  expect(the2030(back)).toEqual({
    line: 'purple',
    time: written('20:30:00'),
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  })
  expect(back.vehicles).toEqual([expect.objectContaining({ plate: '06 BK 1001', at: 'firstStop' })])
})

/** A vehicle that starts the 17:05 Sarı-Kırmızı, and whose start confirms. */
async function drivesThe1705(plate: string) {
  await record.listed(plate, '16:58:00')
  await fixes(plate, [
    ['17:04:20', sariKirmizi(0)],
    ['17:05:00', sariKirmizi(400)],
    ['17:05:20', sariKirmizi(995)],
  ])
}

test('each fix of a vehicle that is back says what it is expected for, until its departure’s time. Being expected for another departure than before is no loss: it can be expected for the first again', async () => {
  await drivesThe1705('06 BK 1001')
  await arrives('06 BK 1001', '17:28:00')
  const backend = backendByHand()
  expect(expecting(await backend.live('17:28:01'))).toEqual(['yellow-red 17:35: 06 BK 1001'])

  // At `doguYurtlar`, Lacivert's first stop. No window is open at `a2Metro` as it leaves.
  await record.fix('06 BK 1001', '17:29:00', sariKirmizi(7900))
  const moved = await backend.live('17:29:01')
  expect(expecting(moved)).toEqual(['blue 18:00: 06 BK 1001'])
  expect(moved.vehicles).toEqual([expect.objectContaining({ plate: '06 BK 1001', at: 'firstStop' })])
  expect(moved.vehicles[0]).not.toHaveProperty('lost')

  await record.fix('06 BK 1001', '17:31:00', sariKirmizi(0))
  expect(expecting(await backend.live('17:31:01'))).toEqual(['yellow-red 17:35: 06 BK 1001'])
})

test('a departure whose time has passed is never the one a vehicle that is back is expected for: with none left from the first stop it is nearest, it is expected for nothing', async () => {
  await drivesThe1705('06 BK 1001')
  // Back a minute after the 17:35, the last departure from `a2Metro`.
  await arrives('06 BK 1001', '17:36:00')
  const backend = backendByHand()

  const live = await backend.live('17:36:01')

  expect(sariKirmiziAt(live, '17:35')).toEqual({ line: 'yellow-red', time: written('17:35:00'), state: 'ghostBus' })
  expect(expecting(live)).toEqual([])
  const [lat, lng] = sariKirmizi(-100)
  expect(live.vehicles).toEqual([{ plate: '06 BK 1001', lat, lng, listedAt: written('16:58:00') }])
})

test('what a vehicle that is back is expected for is fixed at that departure’s time: it starts that one or loses it, and is expected for nothing after', async () => {
  await drivesThe0900('06 BK 1001')
  await arrives('06 BK 1001', '09:25:00')
  // Still by `a2Metro` after the 09:40's time.
  await record.fix('06 BK 1001', '09:40:10', sariKirmizi(-100))
  const backend = backendByHand()
  expect(expecting(await backend.live('09:40:20'))).toEqual(['yellow-red 09:40: 06 BK 1001'])
  expect(sariKirmiziAt(await backend.live('09:40:20'), '09:40')).toMatchObject({ state: 'due' })

  await record.fix('06 BK 1001', '09:43:10', sariKirmizi(-100))

  const lost = await backend.live('09:43:11')
  expect(sariKirmiziAt(lost, '09:40')).toMatchObject({ state: 'ghostBus' })
  expect(expecting(lost)).toEqual([])
  expect(lost.vehicles).toEqual([
    expect.objectContaining({
      plate: '06 BK 1001',
      lost: { line: 'yellow-red', time: written('09:40:00') },
      at: 'firstStop',
    }),
  ])
})

test('a vehicle that is back after a departure’s time, that departure’s window still open, is expected for the one after. Starting the one whose time has passed, it is expected for nothing', async () => {
  await drivesThe0900('06 BK 1001')
  await arrives('06 BK 1001', '09:21:00')
  const backend = backendByHand()

  const back = await backend.live('09:21:01')
  expect(sariKirmiziAt(back, '09:20')).toEqual({ line: 'yellow-red', time: written('09:20:00'), state: 'ghostBus' })
  expect(expecting(back)).toEqual(['yellow-red 09:40: 06 BK 1001'])

  await record.fix('06 BK 1001', '09:22:00', sariKirmizi(400))

  const started = await backend.live('09:22:01')
  expect(sariKirmiziAt(started, '09:20')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })
  expect(expecting(started)).toEqual([])
})

test('a trip that ended lost has not arrived: its vehicle, listed again by its line’s first stop, is not back, and is expected for what its new listing assigns it', async () => {
  await drivesThe0900('06 BK 1001')
  await record.unlisted('06 BK 1001', '09:10:00')
  // No departure is due within 9 min of this listing.
  await listedAt('06 BK 1001', '09:24:00', sariKirmizi(-100))
  const backend = backendByHand()

  const live = await backend.live('09:24:01')

  expect(expecting(live)).toEqual([])
  expect(live.vehicles).toEqual([expect.objectContaining({ plate: '06 BK 1001', listedAt: written('09:24:00') })])
  expect(live.vehicles[0]).not.toHaveProperty('at')
})

test('a backend started while a vehicle is on its trip, and after a listing opened during it, shows the same as one that ran all day', async () => {
  const allDay = backendByHand()
  await drivesThe0900('06 BK 1001')
  expect(expecting(await sameFromARestart(allDay, '09:00:00'))).toEqual([])

  await record.unlisted('06 BK 1001', '09:10:00')
  await sameFromARestart(allDay, '09:10:30')
  // The 09:20 is due 8 min after this listing opens.
  await listedAt('06 BK 1001', '09:12:00', sariKirmizi(5000))
  const resumed = await sameFromARestart(allDay, '09:12:01')
  expect(expecting(resumed)).toEqual([])
  expect(resumed.vehicles).toEqual([{ plate: '06 BK 1001' }])

  const atTheNext = await sameFromARestart(allDay, '09:20:30')
  expect(sariKirmiziAt(atTheNext, '09:20')).toMatchObject({ state: 'ghostBus' })
})

test('a backend started after a vehicle is back, after it is expected for another departure, while its departure is due and after it lost it shows the same as one that ran all day', async () => {
  const allDay = backendByHand()
  await drivesThe0900('06 BK 1001')
  await arrives('06 BK 1001', '09:25:00')
  const back = await sameFromARestart(allDay, '09:25:01')
  expect(expecting(back)).toEqual(['yellow-red 09:40: 06 BK 1001'])

  // No window is open at `a2Metro` as it leaves for `doguYurtlar`.
  await record.fix('06 BK 1001', '09:31:00', sariKirmizi(7900))
  expect(expecting(await sameFromARestart(allDay, '09:31:01'))).toEqual(['blue 18:00: 06 BK 1001'])

  await record.fix('06 BK 1001', '09:33:00', sariKirmizi(0))
  expect(expecting(await sameFromARestart(allDay, '09:33:01'))).toEqual(['yellow-red 09:40: 06 BK 1001'])

  await record.fix('06 BK 1001', '09:40:10', sariKirmizi(0))
  const due = await sameFromARestart(allDay, '09:40:20')
  expect(sariKirmiziAt(due, '09:40')).toMatchObject({ state: 'due', expected: ['06 BK 1001'] })

  await record.fix('06 BK 1001', '09:43:10', sariKirmizi(0))
  const lost = await sameFromARestart(allDay, '09:43:11')
  expect(expecting(lost)).toEqual([])
  expect(lost.vehicles).toEqual([expect.objectContaining({ lost: expect.objectContaining({ line: 'yellow-red' }) })])
})
