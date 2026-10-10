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
  await record.listed('06 DF 8064', '09:00:00')
  await record.fix('06 DF 8064', '09:00:00', a1Gate)
  const backend = backendByHand()

  expect(withoutDepartures(await backend.live('09:00:01'))).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: '2026-10-08T09:00:00+03:00' }],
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

  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:14'))).toEqual({
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') }],
  })
  // The logger has written nothing: the listing's row is still open.
  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:15'))).toEqual({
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
  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:20'))).toEqual({
    vehicles: [],
    upstreamUnreachable: true,
  })

  await record.blindSpot('09:00:05', '09:00:40', { '06 DF 8064': [39.9051, 32.7829] })

  expect(withoutDepartures(await backend.liveWhileQuiet('09:00:41'))).toEqual({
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

test("while Postgres is stopped the backend answers from memory, and says that upstream can't be reached once the last poll it knows of is 10 s old", async () => {
  const backend = await backendWithOneVehicle()
  const oneVehicle = {
    vehicles: [{ plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, listedAt: written('09:00:00') }],
  }
  const live = async (clock: string) => {
    backend.refresh(clock)
    return withoutDepartures((await (await backend.ask(clock)).json()) as LiveResponse)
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
  expect(withoutDepartures(await backend.live('09:00:21'))).toEqual(oneVehicle)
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

test("a day with no timetable is passed over for a line's next first departure, and with no later timetable entered there is none", async () => {
  // Cumhuriyet Bayramı is on Wednesday 28 and Thursday 29 October. Gri's next Saturday is after it.
  const sunday = backendByHand()
  expect((await sunday.live('2026-10-25 18:50:00')).lines['gray-day']).toEqual({
    noEstimates: true,
    finished: true,
    nextFirstDeparture: { serviceDay: '2026-10-31', time: '2026-10-31T08:30:00+03:00' },
  })

  // The last day of the last semester entered.
  const lastDay = backendByHand()
  expect((await lastDay.live('2027-06-19 18:50:00')).lines['gray-day']).toEqual({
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
  // Cumhuriyet Bayramı is on Wednesday 28 and Thursday 29 October.
  await record.listed('06 DF 8064', '2026-10-28 09:00:00')
  await record.fix('06 DF 8064', '2026-10-28 09:00:00', a1Gate)
  await record.listed('06 DF 8063', '2026-10-28 09:00:00')
  await record.fix('06 DF 8063', '2026-10-28 09:00:00', inGarage)
  await record.listed('06 GE 5351', '2026-10-28 09:00:00')
  await record.fix('06 GE 5351', '2026-10-28 09:00:00', outsideCampus)
  const backend = backendByHand()

  const { vehicles, departures, day } = await backend.live('2026-10-28 09:05:00')

  expect(departures).toEqual([])
  expect(vehicles.map((vehicle) => vehicle.plate)).toEqual(['06 DF 8064'])
  expect(day?.today).toMatchObject({ kind: 'holiday', name: 'Cumhuriyet Bayramı' })
})

test("on a day with no timetable the response gives the date the timetable is back, and each line's first departure that day", async () => {
  const holiday = backendByHand()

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
  const backend = backendByHand()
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
  const backend = backendByHand()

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
  // The last semester entered ends on Saturday 19 June 2027.
  const lastDay = backendByHand()
  expect((await lastDay.live('2027-06-19 09:00:00')).day).toEqual({ tomorrow: { kind: 'unavailable' } })

  const after = backendByHand()
  const { departures, day } = await after.live('2027-06-20 09:00:00')
  expect(departures).toEqual([])
  expect(day).toEqual({ today: { kind: 'unavailable' }, tomorrow: { kind: 'unavailable' } })
})

test('the clock alone changes the response at 06:00, from the eve to the day with no timetable: "today" and "tomorrow" are service days', async () => {
  const backend = backendByHand()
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
  const holiday = backendByHand()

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

/** A vehicle's new fixes: each the clock of the poll that showed it first, and where it is. */
async function fixes(plate: string, fixes: [clock: string, place: LatLng][]) {
  for (const [clock, place] of fixes) await record.fix(plate, clock, place)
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
  await record.fix('06 BK 1001', '09:00:00', inGarage)
  const backend = backendByHand()
  // A second short of 2 min in the garage.
  expect((await backend.live('09:01:59')).vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(await the0900(backend, '09:01:59')).toMatchObject({ state: 'tracked', vehicle: '06 BK 1001' })

  // No poll has been successful since, and the record hasn't been read.
  const served = await backend.served('09:02:00')

  expect(served.vehicles).toEqual([])
  expect(served.departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'ghostBus' })
})

test('a start is taken back when its vehicle comes back by the first stop before it confirms: its departure is unstarted again and the vehicle is an unmatched vehicle, which can start it again', async () => {
  await startsThe0900('06 BK 1001')
  const backend = backendByHand()
  expect(await the0900(backend, '08:59:21')).toMatchObject({ state: 'tracked' })

  // 172 m from `a2Metro`.
  await record.fix('06 BK 1001', '08:59:40', sariKirmizi(250))

  const [lng, lat] = data.lines.find((line) => line.id === 'yellow-red')!.path.pointAt(250)
  const live = await backend.live('08:59:41')
  expect(live.vehicles).toEqual([{ plate: '06 BK 1001', lat, lng, listedAt: written('08:52:00') }])
  expect(live.departures[0]).toEqual({ line: 'yellow-red', time: written('09:00:00'), state: 'notDeparted' })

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

  const live = await backend.live('18:06:01')
  expect(live.vehicles).toEqual([expect.objectContaining({ plate: '06 BK 1001', listedAt: written('17:57:00') })])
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
  await record.fix(plate, '08:59:40', sariKirmizi(1200))
}

test('a tracked trip ends on arrival: its departure is finished and leaves the response, and its vehicle is an unmatched vehicle again', async () => {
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
  expect(live.departures[0]).toEqual({ line: 'yellow-red', time: written('09:20:00'), state: 'ghostBus' })
  expect(live.vehicles).toEqual([expect.objectContaining({ plate: '06 BK 1001', listedAt: written('08:52:00') })])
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
  // The 18:00 Lacivert's window opens at 17:57.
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

test('until lost tracking is on the map, a tracked trip ends there when its listing closes, and is back if it resumes', async () => {
  await drivesThe0900('06 BK 1001')
  await record.fix('06 BK 1001', '09:04:00', sariKirmizi(3000))
  const backend = backendByHand()
  expect(await the0900(backend, '09:04:01')).toMatchObject({ state: 'tracked' })

  await record.unlisted('06 BK 1001', '09:04:10')

  const lost = await backend.live('09:04:40')
  expect(lost.vehicles).toEqual([])
  // Its window is open until 09:10.
  expect(lost.departures[0]).toEqual({ line: 'yellow-red', time: written('09:20:00'), state: 'notDeparted' })

  // Listed again within 15 min, ahead on its line's path.
  await record.listed('06 BK 1001', '09:12:00')
  await record.fix('06 BK 1001', '09:12:00', sariKirmizi(7000))

  const resumed = await backend.live('09:12:01')
  expect(resumed.vehicles).toEqual([{ plate: '06 BK 1001' }])
  expect(resumed.departures[0]).toEqual({
    line: 'yellow-red',
    time: written('09:00:00'),
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt: written('08:59:20'),
    fix: { place: 7000, time: written('09:12:00') },
  })
})

test('while upstream can’t be reached every listing counts as closed, so no trip is on the map', async () => {
  await drivesThe0900('06 BK 1001')
  const backend = backendByHand()
  expect(await the0900(backend, '08:59:41')).toMatchObject({ state: 'tracked' })

  const quiet = await backend.liveWhileQuiet('08:59:51')

  expect(quiet.upstreamUnreachable).toBe(true)
  expect(quiet.vehicles).toEqual([])
  expect(quiet.departures[0]).toEqual({ line: 'yellow-red', time: written('09:20:00'), state: 'notDeparted' })
  expect(await the0900(backend, '08:59:52')).toMatchObject({ state: 'tracked' })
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
      fix: { place: 9000, time: written('09:19:00') },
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
