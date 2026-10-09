import { gunzipSync } from 'node:zlib'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import type { LiveResponse } from '@ring/types'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { createBackend } from './backend.ts'
import type { Backend } from './backend.ts'
import { loadData } from './data/load.ts'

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
  await db.sql`truncate observations, listings, blind_spots, last_successful_poll restart identity`
})

afterEach(async () => {
  await Promise.all(backends.map((backend) => backend.close()))
  backends = []
})

/**
 * A time of 8 October, from its HH:MM:SS: one from 06:00 on is of the service day most tests are on, and an
 * earlier one of the service day before. `+1 HH:MM:SS` is that time of 9 October.
 */
const at = (clock: string) => new Date(written(clock))

/** That time as the response writes a time. */
const written = (clock: string) =>
  clock.startsWith('+1 ') ? `2026-10-09T${clock.slice(3)}+03:00` : `2026-10-08T${clock}+03:00`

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
  /** A vehicle's new fix, in the poll at `clock`. `ago` is in minutes, as upstream gives it. */
  async fix(plate: string, clock: string, [lat, lng]: LatLng, ago = 0) {
    await db.sql`
      insert into observations (timestamp, plate, lat, lng, ago)
      values (${at(clock)}, ${plate}, ${lat}, ${lng}, ${ago})`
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
 * are each read of the record and each refresh of the response.
 */
function backendByHand(databaseUrl = db.url) {
  let time: Date
  const backend = createBackend({ data, databaseUrl, now: () => time, readWithin: 300 })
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

test('a vehicle upstream lists is shown: its plate, where its latest fix is and when it was listed', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()

  expect(await backend.live('09:00:01')).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: '2026-10-08T09:00:00+03:00' }],
  })
})

test("a time is written to the whole second, with Turkey's offset from UTC", async () => {
  await db.sql`insert into listings (plate, listed_at) values ('06 DF 8064', '2026-10-08T06:30:15.750Z')`
  await record.fix('06 DF 8064', '09:30:16', a1Gate)
  const backend = backendByHand()

  const { vehicles } = await backend.live('09:30:17')

  expect(vehicles.map((vehicle) => vehicle.listedAt)).toEqual(['2026-10-08T09:30:15+03:00'])
})

test('a vehicle that moves is shown where its latest fix is', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()
  await backend.live('09:00:01')

  await record.fix('06 DF 8064', '09:00:07', [39.9062, 32.7836])
  await record.fix('06 DF 8064', '09:00:13', [39.9051, 32.7829])

  expect((await backend.live('09:00:14')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('09:00:00') },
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
  await record.listed('06 DF 8064', '09:20:00')
  await record.fix('06 DF 8064', '09:20:00', a1Gate, 0.2)

  expect((await backend.live('09:20:01')).vehicles).toEqual([
    { plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:20:00') },
  ])
})

/** Outside the campus polygon: on the road to the city, north of the A1 gate. */
const outsideCampus: LatLng = [39.9125, 32.7862]

test('a vehicle is shown only while its latest fix is inside the campus polygon', async () => {
  await record.listed('06 DF 8064', '09:00:00')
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
  await record.listed('06 DF 8064', '09:40:00')
  await record.fix('06 DF 8064', '09:40:00', inGarage)
  const backend = backendByHand()

  expect((await backend.live('09:40:01')).vehicles).toEqual([])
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

test("once the last successful poll is 10 s old no vehicle is shown, and the response says that upstream can't be reached", async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.polled('09:00:05')
  const backend = backendByHand()

  expect(await backend.liveWhileQuiet('09:00:14')).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') }],
  })
  // The logger has written nothing: the listing's row is still open.
  expect(await backend.liveWhileQuiet('09:00:15')).toEqual({ vehicles: [], upstreamUnreachable: true })
})

test("with no successful poll in the record at all, the response says that upstream can't be reached", async () => {
  const backend = backendByHand()

  expect(await backend.liveWhileQuiet('09:00:00')).toEqual({ vehicles: [], upstreamUnreachable: true })
})

test('after a blind spot, the vehicles upstream still lists are shown again, listed from its end', async () => {
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  await record.listed('06 DF 8063', '09:00:00')
  await record.fix('06 DF 8063', '09:00:00', a1Gate)
  await record.polled('09:00:05')
  const backend = backendByHand()
  expect(await backend.liveWhileQuiet('09:00:20')).toEqual({ vehicles: [], upstreamUnreachable: true })

  await record.blindSpot('09:00:05', '09:00:40', { '06 DF 8064': [39.9051, 32.7829] })

  expect(await backend.liveWhileQuiet('09:00:41')).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.9051, lng: 32.7829, listedAt: written('09:00:40') }],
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
  expect(served).toEqual({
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

/** A backend that serves one listed vehicle, read at 09:00:01. */
async function backendWithOneVehicle() {
  await record.listed('06 DF 8064', '09:00:00')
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
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') }],
  }

  const compressed = await backend.ask('09:00:04', '/live', { 'Accept-Encoding': 'gzip, deflate, br' })
  expect(compressed.headers.get('Content-Encoding')).toBe('gzip')
  expect(JSON.parse(gunzipSync(Buffer.from(await compressed.arrayBuffer())).toString())).toEqual(expected)

  const plain = await backend.ask('09:00:04')
  expect(plain.headers.get('Content-Encoding')).toBeNull()
  expect(await plain.json()).toEqual(expected)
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

test("while Postgres is stopped the backend answers from memory, and says that upstream can't be reached once the last poll it knows of is 10 s old", async () => {
  const backend = await backendWithOneVehicle()
  const oneVehicle = {
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') }],
  }
  const live = async (clock: string) => {
    backend.refresh(clock)
    return (await backend.ask(clock)).json()
  }
  const postgres = await stopPostgres()

  expect(await backend.read('09:00:04')).toMatchObject({ successful: false })
  expect(await live('09:00:04')).toEqual(oneVehicle)
  expect(await backend.read('09:00:11')).toMatchObject({ successful: false })
  expect(await live('09:00:11')).toEqual({ vehicles: [], upstreamUnreachable: true })
  expect((await backend.ask('09:00:11', '/health')).status).toBe(200)

  // It connects again by itself, a second after it was refused.
  await postgres.back()
  const readAgain = async () => expect(await backend.read('09:00:20')).toMatchObject({ successful: true })
  await vi.waitFor(readAgain, 3000)
  expect(await backend.live('09:00:21')).toEqual(oneVehicle)
})
