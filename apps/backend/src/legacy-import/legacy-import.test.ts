import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createEmptyDatabase, createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { importLegacy } from './legacy-import.ts'

/** The record the import writes to. */
let record: TestDatabase
/** The legacy logger's database, made up: `ring_history` and `ring_archive`. */
let legacy: TestDatabase
/** The database the 2026-01-18 backup was restored to, made up: its `ring_history`. */
let restored: TestDatabase

/** The columns the legacy logger gave its tables. `fix_ts` came later, after the backup was taken. */
const legacyColumns = `
  id integer primary key, trip_id varchar, lat varchar, lng varchar, address varchar, color varchar,
  state varchar, plate varchar, timestamp timestamptz, service_time integer`

beforeAll(async () => {
  ;[record, legacy, restored] = await Promise.all([
    createTestDatabase(),
    createEmptyDatabase(),
    createEmptyDatabase(),
  ])
  await legacy.sql.unsafe(`
    create table ring_history (${legacyColumns}, fix_ts timestamptz);
    create table ring_archive (${legacyColumns}, fix_ts timestamptz)`)
  await restored.sql.unsafe(`create table ring_history (${legacyColumns})`)
})

afterAll(async () => {
  await Promise.all([record.drop(), legacy.drop(), restored.drop()])
})

beforeEach(async () => {
  await record.sql`truncate observations, listings, blind_spots, last_successful_poll restart identity`
  await legacy.sql`truncate ring_history, ring_archive`
  await restored.sql`truncate ring_history`
})

/**
 * A time of Tuesday 10 March 2026, from its HH:MM:SS, when no legacy row had a `fix_ts` yet.
 * `2026-09-01 HH:MM:SS` is that time of the date it names.
 */
const at = (clock: string) => {
  const [time, date = '2026-03-10'] = clock.split(' ').reverse()
  return new Date(`${date}T${time}+03:00`)
}

/** A legacy row. */
interface LegacyRow {
  id: number
  timestamp: Date | null
  plate: string | null
  lat: string | null
  lng: string | null
  address: string
  color: string
  state: string
  fix_ts?: Date | null
}

/**
 * A legacy row of one vehicle by the A1 gate, with some of its fields changed. Its poll was at `time`, which
 * is a clock for `at`, a time or none.
 */
const row = (id: number, time: string | Date | null, changes: Partial<LegacyRow> = {}): LegacyRow => ({
  id,
  timestamp: typeof time === 'string' ? at(time) : time,
  plate: '06 DF 8064',
  lat: '39.907168',
  lng: '32.784343',
  address: 'ODTU A1 Kapisi',
  color: '#9600CD',
  state: ' - ODTU A1 Kapisi - purple',
  ...changes,
})

/** Rows the legacy logger's `ring_history` holds. */
const inHistory = (...rows: LegacyRow[]) =>
  legacy.sql`insert into ring_history ${legacy.sql(rows.map((row) => ({ fix_ts: null, ...row })))}`

/** Rows the legacy logger's `ring_archive` holds, where its daily cleaner moved them. */
const inArchive = (...rows: LegacyRow[]) =>
  legacy.sql`insert into ring_archive ${legacy.sql(rows.map((row) => ({ fix_ts: null, ...row })))}`

/** Rows the 2026-01-18 backup holds. */
const inBackup = (...rows: LegacyRow[]) => restored.sql`insert into ring_history ${restored.sql(rows)}`

/** One run of the import, from the made-up legacy databases into the record. */
const importOnce = () =>
  importLegacy({ databaseUrl: record.url, legacyUrl: legacy.url, restoredUrl: restored.url })

const observations = () => record.sql`select * from observations order by id`

test('a legacy row becomes an observation: its address, color and state as `addr`, `clr` and `key`, and its id as `legacy_id`', async () => {
  await inHistory(row(700001, '09:00:00'))

  await importOnce()

  expect(await observations()).toEqual([
    {
      id: 1,
      timestamp: at('09:00:00'),
      plate: '06 DF 8064',
      lat: 39.907168,
      lng: 32.784343,
      addr: 'ODTU A1 Kapisi',
      dir: null,
      sp: null,
      clr: '#9600CD',
      ago: null,
      key: ' - ODTU A1 Kapisi - purple',
      legacy_id: 700001,
    },
  ])
})

/** A time as its HH:MM:SS of the day. */
const clockOf = (time: Date | null) => time && time.toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul' })

/** Each observation's poll time as HH:MM:SS, with the fields a test names. */
async function observed(...fields: string[]) {
  const rows = await observations()
  return rows.map((row) => [clockOf(row.timestamp), ...fields.map((field) => row[field])])
}

test('a row with a `fix_ts` gets an `ago`: how long before its poll the fix was, in minutes', async () => {
  await inHistory(
    row(900001, '2026-09-01 09:00:30', { fix_ts: at('2026-09-01 09:00:12') }),
    row(900002, '2026-09-01 09:00:40', { fix_ts: at('2026-09-01 09:00:40'), lat: '39.9072' }),
  )

  await importOnce()

  expect(await observed('ago')).toEqual([
    ['09:00:30', 0.3],
    ['09:00:40', 0],
  ])
})

test('the three sources are taken as one, by the legacy id: a row two of them hold is written once', async () => {
  // Each row is at a place of its own: its id as the last digits of its latitude.
  const numbered = (id: number, clock: string) => row(id, `2025-12-01 ${clock}`, { lat: `39.9${id}` })
  // The backup still has the rows the tables lost, such as 102, and the tables have what came after it.
  await inBackup(numbered(101, '09:00:00'), numbered(102, '09:00:20'), numbered(103, '09:00:40'))
  await inHistory(numbered(101, '09:00:00'), numbered(105, '09:01:20'))
  await inArchive(numbered(103, '09:00:40'), numbered(104, '09:01:00'))

  await importOnce()

  expect(await observed('legacy_id', 'lat')).toEqual([
    ['09:00:00', 101, 39.9101],
    ['09:00:20', 102, 39.9102],
    ['09:00:40', 103, 39.9103],
    ['09:01:00', 104, 39.9104],
    ['09:01:20', 105, 39.9105],
  ])
})

test('a row that two sources hold is taken from `ring_history` before `ring_archive`, and from either before the backup', async () => {
  // Each row says in `address` which source it is in, and is at a place of its own.
  const held = (id: number, source: string) => row(id, '2025-12-01 09:00:00', { lat: `39.9${id}`, address: source })
  await inHistory(held(101, 'ring_history'), held(103, 'ring_history'))
  await inArchive(held(101, 'ring_archive'), held(102, 'ring_archive'))
  await inBackup(held(101, 'backup'), held(102, 'backup'), held(103, 'backup'), held(104, 'backup'))

  await importOnce()

  expect(await record.sql`select legacy_id, addr from observations order by id`).toEqual([
    { legacy_id: 101, addr: 'ring_history' },
    { legacy_id: 102, addr: 'ring_archive' },
    { legacy_id: 103, addr: 'ring_history' },
    { legacy_id: 104, addr: 'backup' },
  ])
})

test('it reads and writes more rows than it holds at once, from both databases in the order of their ids', async () => {
  // 11,000 rows of one vehicle, 400 s apart and each at a new position: the odd ids in `ring_history` and the
  // even ones in the backup.
  const rows = (odd: number) => `
    insert into ring_history (id, timestamp, plate, lat, lng)
    select id, timestamptz '2025-12-01 06:00:00+03' + id * interval '400 seconds', '06 DF 8064',
      (39.9 + id * 0.000001)::text, '32.784343'
    from generate_series(1, 11000) id where id % 2 = ${odd}`
  await legacy.sql.unsafe(rows(1))
  await restored.sql.unsafe(rows(0))

  await importOnce()

  // Written in the order of the legacy ids, the nth observation is of legacy id n.
  expect(await record.sql`select count(*)::int, count(*) filter (where id = legacy_id)::int as in_order from observations`).toEqual([
    { count: 11000, in_order: 11000 },
  ])
  expect(await record.sql`select count(*)::int, count(*) filter (where listed_at = unlisted_at)::int as of_one_row from listings`).toEqual([
    { count: 11000, of_one_row: 11000 },
  ])
})

test('a `ring_archive` row is an observation like any other, with no flag', async () => {
  await inArchive(row(700001, '09:00:00'))
  await inHistory(row(700002, '09:00:20', { lat: '39.9072' }))

  await importOnce()

  const [archived, kept] = await observations()
  expect(archived).toEqual({ ...kept, id: 1, timestamp: at('09:00:00'), lat: 39.907168, legacy_id: 700001 })
})

test("rows that repeat a vehicle's position are one fix served again: one observation, with the first row's time", async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:11'),
    row(700003, '09:00:22'),
    // It moved.
    row(700004, '09:00:33', { lng: '32.7844' }),
    row(700005, '09:00:44', { lng: '32.7844' }),
    // Back where it was, which is a new fix.
    row(700006, '09:00:55'),
  )

  await importOnce()

  expect(await observed('legacy_id', 'lng')).toEqual([
    ['09:00:00', 700001, 32.784343],
    ['09:00:33', 700004, 32.7844],
    ['09:00:55', 700006, 32.784343],
  ])
})

test('a fix is one vehicle\'s: two vehicles at one position each get their observation', async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:00', { plate: '06 DF 8063' }),
    row(700003, '09:00:11'),
    row(700004, '09:00:11', { plate: '06 DF 8063' }),
  )

  await importOnce()

  expect(await observed('legacy_id', 'plate')).toEqual([
    ['09:00:00', 700001, '06 DF 8064'],
    ['09:00:00', 700002, '06 DF 8063'],
  ])
})

test("rows that have a `fix_ts` are one fix only when it is within 6 s of the fix's first row's too", async () => {
  const on = (clock: string) => `2026-09-01 ${clock}`
  await inHistory(
    row(900001, on('09:00:00'), { fix_ts: at(on('09:00:00')) }),
    // Served again: `fix_ts` comes from upstream's `ago`, which moves in 6 s steps.
    row(900002, on('09:00:20'), { fix_ts: at(on('09:00:04')) }),
    row(900003, on('09:00:40'), { fix_ts: at(on('09:00:06')) }),
    // The vehicle hasn't moved, and its tracker has a new fix.
    row(900004, on('09:01:00'), { fix_ts: at(on('09:00:07')) }),
    row(900005, on('09:01:20'), { fix_ts: at(on('09:00:13')) }),
    // 1 s from the row before it, and 7 s from the first row of that fix.
    row(900006, on('09:01:40'), { fix_ts: at(on('09:00:14')) }),
  )

  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['09:00:00', 900001],
    ['09:01:00', 900004],
    ['09:01:40', 900006],
  ])
})

test('each row is asked for its own `fix_ts`, not its date: next to a row without one, position decides alone', async () => {
  // `fix_ts` starts partway through 2 August 2026.
  const on = (clock: string) => `2026-08-02 ${clock}`
  await inHistory(
    row(800001, on('18:21:40')),
    row(800002, on('18:21:51')),
    row(800003, on('18:22:02'), { fix_ts: at(on('18:20:02')) }),
    row(800004, on('18:22:13'), { fix_ts: at(on('18:22:13')), lng: '32.7844' }),
    row(800005, on('18:22:44'), { fix_ts: at(on('18:22:26')), lng: '32.7844' }),
  )

  await importOnce()

  expect(await observed('legacy_id', 'ago')).toEqual([
    ['18:21:40', 800001, null],
    ['18:22:13', 800004, 0],
    ['18:22:44', 800005, 0.3],
  ])
})

test("a fix whose first row has no `fix_ts` takes the first one its rows have, and a row over 6 s from that is a new fix", async () => {
  const on = (clock: string) => `2026-08-02 ${clock}`
  await inHistory(
    row(800001, on('18:21:40')),
    // The vehicle stands still, and its rows have a `fix_ts` from here on.
    row(800002, on('18:22:00'), { fix_ts: at(on('18:20:00')) }),
    row(800003, on('18:22:20'), { fix_ts: at(on('18:20:04')) }),
    // Its tracker's next fix, 5 minutes after the last.
    row(800004, on('18:25:10'), { fix_ts: at(on('18:25:00')) }),
  )

  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['18:21:40', 800001],
    ['18:25:10', 800004],
  ])
})

/** Each listing as its plate and its two times as HH:MM:SS, in the order they were written. */
async function listings() {
  const rows = await record.sql`select * from listings order by id`
  return rows.map((row) => [row.plate, clockOf(row.listed_at), clockOf(row.unlisted_at)])
}

test("a vehicle's rows are one listing, from the first to the last, until two in a row are over 330 s apart", async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:02:00', { lng: '32.7844' }),
    // 330 s on. A parked tracker reports at least every 300 s, so this long a silence says nothing.
    row(700003, '09:07:30', { lng: '32.7845' }),
    // 331 s on.
    row(700004, '09:13:01', { lng: '32.7846' }),
    // The same fix served again, which still shows the vehicle listed.
    row(700005, '09:13:30', { lng: '32.7846' }),
  )

  await importOnce()

  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:07:30'],
    ['06 DF 8064', '09:13:01', '09:13:30'],
  ])
})

test('each vehicle has its own listings, written in the order they opened', async () => {
  const other = { plate: '06 DF 8063' }
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:01:00', other),
    row(700003, '09:05:00', { ...other, lng: '32.7844' }),
    // The first vehicle is back after 9 min, while the other was shown all along.
    row(700004, '09:09:00', { lng: '32.7845' }),
    row(700005, '09:10:00', { ...other, lng: '32.7846' }),
  )

  await importOnce()

  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:00'],
    ['06 DF 8063', '09:01:00', '09:10:00'],
    ['06 DF 8064', '09:09:00', '09:09:00'],
  ])
})

test("a listing's first row is a new fix, also where the vehicle is at the position it was last shown at", async () => {
  await inHistory(
    row(700001, '23:00:00'),
    row(700002, '23:00:11'),
    // Parked overnight. Its tracker reported all night, so this isn't the evening's fix served again.
    row(700003, '2026-03-11 07:00:00'),
    row(700004, '2026-03-11 07:00:11'),
  )

  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['23:00:00', 700001],
    ['07:00:00', 700003],
  ])
})

test('it writes no blind spot, also where the legacy rows have a hole of weeks', async () => {
  await inBackup(row(515112, '2026-01-17 23:09:00'))
  await inArchive(row(515113, '2026-02-08 08:50:00'))

  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['23:09:00', 515112],
    ['08:50:00', 515113],
  ])
  expect(await record.sql`select * from blind_spots`).toEqual([])
  expect(await record.sql`select * from last_successful_poll`).toEqual([])
})

test("a row with no timestamp is left out: it can't be an observation, and shows no vehicle listed", async () => {
  await inArchive(
    row(1010668, '2026-09-20 09:00:00'),
    row(1010669, null, { lng: '32.7844' }),
    row(1010670, null, { lng: '32.7845' }),
    row(1010671, '2026-09-20 09:00:30', { lng: '32.7846' }),
  )

  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['09:00:00', 1010668],
    ['09:00:30', 1010671],
  ])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:30']])
})

test('a row with no plate or no position is left out too, as the new logger leaves such a vehicle out', async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:10', { lat: null }),
    row(700003, '09:00:20', { lng: '' }),
    row(700004, '09:00:30', { plate: null }),
    row(700005, '09:00:40', { lng: '32.7846' }),
  )

  await importOnce()

  expect(await observed('legacy_id', 'lat', 'lng')).toEqual([
    ['09:00:00', 700001, 39.907168, 32.784343],
    ['09:00:40', 700005, 39.907168, 32.7846],
  ])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:40']])
})

/** Every row of the record. */
const everything = async () => ({
  observations: await observations(),
  listings: await record.sql`select * from listings order by id`,
  blindSpots: await record.sql`select * from blind_spots order by id`,
  lastSuccessfulPoll: await record.sql`select * from last_successful_poll`,
})

test('run again with no new legacy rows, it writes nothing', async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:20', { lng: '32.7844' }),
    // The last row is its fix served again, so no observation has its id.
    row(700003, '09:00:40', { lng: '32.7844' }),
  )
  await inBackup(row(100001, '2025-12-01 09:00:00'))
  await importOnce()
  const written = await everything()
  expect(written.observations).toHaveLength(3)

  await importOnce()

  expect(await everything()).toEqual(written)
})

test('run again after the legacy logger wrote more, it appends what one run over all of it would have written', async () => {
  const other = { plate: '06 DF 8063' }
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:20', { lng: '32.7844' }),
    row(700003, '09:00:40', { lng: '32.7844' }),
    row(700004, '09:00:50', other),
  )
  await importOnce()
  const before = await observations()

  await inHistory(
    // Still the fix of 700002, and still the listing the first run wrote.
    row(700005, '09:01:00', { lng: '32.7844' }),
    row(700006, '09:01:20', { lng: '32.7845' }),
    // The other vehicle was last shown over 330 s ago.
    row(700007, '09:10:00', other),
    row(700008, '09:10:10', other),
  )
  await importOnce()

  expect((await observations()).slice(0, before.length)).toEqual(before)
  expect(await observed('legacy_id')).toEqual([
    ['09:00:00', 700001],
    ['09:00:20', 700002],
    ['09:00:50', 700004],
    ['09:01:20', 700006],
    ['09:10:00', 700007],
  ])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:01:20'],
    ['06 DF 8063', '09:00:50', '09:00:50'],
    ['06 DF 8063', '09:10:00', '09:10:10'],
  ])
})

test("a later run still knows the `fix_ts` of the fix the run before ended on", async () => {
  const on = (clock: string) => `2026-09-01 ${clock}`
  await inHistory(row(900001, on('09:00:20'), { fix_ts: at(on('09:00:02')) }))
  await importOnce()

  await inHistory(
    row(900002, on('09:00:40'), { fix_ts: at(on('09:00:08')) }),
    row(900003, on('09:01:00'), { fix_ts: at(on('09:00:09')) }),
  )
  await importOnce()

  expect(await observed('legacy_id')).toEqual([
    ['09:00:20', 900001],
    ['09:01:00', 900003],
  ])
})

/**
 * Starts the new logger as a process, writing to the record. It polls a made-up upstream, which answers each
 * poll with the one vehicle the legacy rows here are of.
 */
async function startLogger() {
  const upstream = createServer((_, response) => {
    // Node 26's fetch waits 2 s before it asks again over a connection this server kept open.
    response.setHeader('connection', 'close')
    response.end(JSON.stringify([{ id: '06 DF 8064', lat: '39.907168', lng: '32.784343', ago: 0.2, stops: [] }]))
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const logger = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(import.meta.dirname, '../../../logger'),
    env: {
      ...process.env,
      DATABASE_URL: record.url,
      UPSTREAM_URL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/ring.json`,
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  onTestFinished(() => {
    logger.kill('SIGKILL')
    upstream.closeAllConnections()
    upstream.close()
  })
}

test("it stops at the time the new logger's record begins: with a logger started first, it writes nothing from then on", async () => {
  await startLogger()
  // The logger's first poll, which shows the vehicle listed.
  const begins = await vi.waitFor(
    async () => {
      const [first] = await record.sql<{ timestamp: Date }[]>`select timestamp from observations`
      expect(first).toBeDefined()
      return first!.timestamp.getTime()
    },
    { timeout: 8000 },
  )
  const secondsOn = (seconds: number) => new Date(begins + seconds * 1000)
  await inHistory(
    row(700001, secondsOn(-40)),
    row(700002, secondsOn(-20), { lng: '32.7844' }),
    // The legacy logger kept running.
    row(700003, secondsOn(0), { lng: '32.7845' }),
    row(700004, secondsOn(20), { lng: '32.7846' }),
  )

  await importOnce()

  expect(await record.sql`select timestamp, plate, legacy_id from observations order by timestamp`).toEqual([
    { timestamp: secondsOn(-40), plate: '06 DF 8064', legacy_id: 700001 },
    { timestamp: secondsOn(-20), plate: '06 DF 8064', legacy_id: 700002 },
    { timestamp: secondsOn(0), plate: '06 DF 8064', legacy_id: null },
  ])
  // The legacy rows' listing ends with the last of them the import took. The logger's own is still open.
  expect(await record.sql`select plate, listed_at, unlisted_at from listings order by listed_at`).toEqual([
    { plate: '06 DF 8064', listed_at: secondsOn(-40), unlisted_at: secondsOn(-20) },
    { plate: '06 DF 8064', listed_at: secondsOn(0), unlisted_at: null },
  ])
}, 15_000)

test("the logger's record begins with the first time it speaks of: a blind spot's start, where that is before its first observation", async () => {
  // A logger that polled from 08:00 and saw no vehicle, was down from 08:30 to 09:00, and then saw one.
  const blindSpot = { started_at: at('08:30:00'), ended_at: at('09:00:00'), why: 'logger' }
  await record.sql`insert into blind_spots ${record.sql(blindSpot)}`
  await record.sql`
    insert into observations ${record.sql({ timestamp: at('09:00:00'), plate: '06 DF 8064', lat: 39.9, lng: 32.78 })}`
  await record.sql`insert into last_successful_poll ${record.sql({ polled_at: at('09:20:00') })}`
  await inHistory(
    row(700001, '08:29:50'),
    row(700002, '08:30:00', { lng: '32.7844' }),
    row(700003, '08:45:00', { lng: '32.7845' }),
    row(700004, '09:10:00', { lng: '32.7846' }),
  )

  await importOnce()

  expect(await record.sql`select legacy_id from observations where legacy_id is not null`).toEqual([
    { legacy_id: 700001 },
  ])
})

test('a logger that has seen no vehicle yet has a record too: the import stops at its last successful poll', async () => {
  await record.sql`insert into last_successful_poll ${record.sql({ polled_at: at('09:20:00') })}`
  await inHistory(row(700001, '09:19:50'), row(700002, '09:20:00', { lng: '32.7844' }))

  await importOnce()

  expect(await observed('legacy_id')).toEqual([['09:19:50', 700001]])
})

test("run again once the logger has started, it carries on the listing it wrote itself, not the logger's", async () => {
  await inHistory(row(700001, '08:50:00'), row(700002, '08:50:20', { lng: '32.7844' }))
  await importOnce()
  // The logger starts at 09:00 and shows the same vehicle listed.
  await record.sql`
    insert into observations ${record.sql({ timestamp: at('09:00:00'), plate: '06 DF 8064', lat: 39.9, lng: 32.78 })}`
  await record.sql`insert into listings ${record.sql({ plate: '06 DF 8064', listed_at: at('09:00:00') })}`
  await record.sql`insert into last_successful_poll ${record.sql({ polled_at: at('09:20:00') })}`
  await inHistory(
    // What the legacy logger wrote between the first run and the logger's start.
    row(700003, '08:52:00', { lng: '32.7845' }),
    row(700004, '08:59:00', { lng: '32.7846' }),
    row(700005, '09:00:10', { lng: '32.7847' }),
  )

  await importOnce()

  expect(await record.sql`select legacy_id from observations where legacy_id is not null order by id`).toEqual([
    { legacy_id: 700001 },
    { legacy_id: 700002 },
    { legacy_id: 700003 },
    { legacy_id: 700004 },
  ])
  expect(await listings()).toEqual([
    ['06 DF 8064', '08:50:00', '08:52:00'],
    ['06 DF 8064', '09:00:00', null],
    ['06 DF 8064', '08:59:00', '08:59:00'],
  ])
})

test('it opens both legacy databases read-only', async () => {
  // Each made-up `ring_history` says in `state` whether the session reading it could write.
  for (const { sql } of [legacy, restored]) {
    await sql.unsafe(`
      alter table ring_history rename to history_rows;
      create view ring_history as
        select h.*, current_setting('transaction_read_only')::varchar as state
        from (select * from history_rows) h (id, trip_id, lat, lng, address, color, written_state)`)
    onTestFinished(async () => {
      await sql.unsafe('drop view ring_history; alter table history_rows rename to ring_history')
    })
  }
  await legacy.sql`insert into history_rows ${legacy.sql({ fix_ts: null, ...row(700001, '09:00:00') })}`
  await restored.sql`insert into history_rows ${restored.sql(row(100001, '2025-12-01 09:00:00'))}`

  await importOnce()

  expect(await record.sql`select legacy_id, key from observations order by legacy_id`).toEqual([
    { legacy_id: 100001, key: 'on' },
    { legacy_id: 700001, key: 'on' },
  ])
})

/** How long a test that runs the command may take, in ms: a start takes over a second while every test runs. */
const commandTimeout = 30_000

/** Runs `pnpm legacy-import` at the repo root, as the user does, with the made-up databases in the environment. */
function runCommand(changes: NodeJS.ProcessEnv = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = {
    ...process.env,
    DATABASE_URL: record.url,
    LEGACY_DATABASE_URL: legacy.url,
    RESTORED_DATABASE_URL: restored.url,
    ...changes,
  }
  return new Promise((resolve) => {
    const cwd = join(import.meta.dirname, '../../../..')
    execFile('pnpm', ['--silent', 'legacy-import'], { cwd, env }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    })
  })
}

test('pnpm legacy-import prints, for each source, the rows it read, the observations and listings it wrote, and the first and last service day', async () => {
  const other = { plate: '06 DF 8063' }
  const moved = { lng: '32.7844' }
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:00:20', moved),
    row(700003, '09:00:40', moved),
    row(700004, '09:00:50', other),
  )
  await inArchive(
    row(100002, '2025-12-01 09:00:20', moved),
    row(600001, '2026-02-08 10:00:00'),
    // Before 06:00, so still the service day of the 8th.
    row(600002, '2026-02-09 01:30:00', moved),
    row(600003, null),
  )
  await inBackup(row(100001, '2025-12-01 09:00:00'), row(100002, '2025-12-01 09:00:20', moved))

  const { code, stdout, stderr } = await runCommand()

  expect(stderr).toBe('')
  expect(stdout).toBe(
    [
      '              rows read  taken  observations  listings  first day   last day',
      'ring_history          4      4             3         2  2026-03-10  2026-03-10',
      'ring_archive          4      4             3         2  2025-12-01  2026-02-08',
      'backup                2      1             1         1  2025-12-01  2025-12-01',
      'all                  10      9             7         5  2025-12-01  2026-03-10',
      'A row that two sources hold is taken from the one listed first.',
      '1 row left out: 1 with no time, 0 with no plate or no position.',
      '',
    ].join('\n'),
  )
  expect(code).toBe(0)
  expect(await observed('legacy_id')).toHaveLength(7)
}, commandTimeout)

test('a later run says where it read on from and where it stopped, and a run with nothing to write says so', async () => {
  await inHistory(row(700001, '09:00:00'), row(700002, '09:00:20', { lng: '32.7844' }))
  await runCommand()
  await record.sql`insert into last_successful_poll ${record.sql({ polled_at: at('09:20:00') })}`
  await inHistory(row(700003, '09:01:00', { lng: '32.7845' }), row(700004, '09:30:00', { lng: '32.7846' }))

  const second = await runCommand()

  expect(second.stdout).toBe(
    [
      '              rows read  taken  observations  listings  first day   last day',
      'ring_history          1      1             1         0  2026-03-10  2026-03-10',
      'ring_archive          0      0             0         0  -           -',
      'backup                0      0             0         0  -           -',
      'all                   1      1             1         0  2026-03-10  2026-03-10',
      'A row that two sources hold is taken from the one listed first.',
      'Read on from legacy id 700002, the last an earlier run wrote.',
      "Stopped at 2026-03-10 09:20:00, where the logger's record begins.",
      '1 listing of an earlier run carried on.',
      '',
    ].join('\n'),
  )

  const third = await runCommand()

  expect(third.stdout).toBe(
    [
      '              rows read  taken  observations  listings  first day  last day',
      'ring_history          0      0             0         0  -          -',
      'ring_archive          0      0             0         0  -          -',
      'backup                0      0             0         0  -          -',
      'all                   0      0             0         0  -          -',
      'A row that two sources hold is taken from the one listed first.',
      'Read on from legacy id 700003, the last an earlier run wrote.',
      "Stopped at 2026-03-10 09:20:00, where the logger's record begins.",
      'Nothing written.',
      '',
    ].join('\n'),
  )
  expect(third.code).toBe(0)
}, commandTimeout)

test("with a database's address not set, the command says which and exits with 1", async () => {
  await inHistory(row(700001, '09:00:00'))

  // Set to nothing, so that `.env` doesn't give it.
  const { code, stdout, stderr } = await runCommand({ LEGACY_DATABASE_URL: '' })

  expect(stdout).toBe('')
  expect(stderr).toContain('Error: LEGACY_DATABASE_URL is not set')
  expect(code).toBe(1)
  expect(await observations()).toEqual([])
}, commandTimeout)

test("a row whose time is before the row's before it doesn't take its listing's end back", async () => {
  await inHistory(
    row(700001, '09:00:00'),
    row(700002, '09:03:00', { lng: '32.7844' }),
    // The legacy logs hold a row like this one: its id is later than its time.
    row(700003, '09:01:00', { lng: '32.7845' }),
    // 300 s after the vehicle was last shown, and 420 s after the row before.
    row(700004, '09:08:00', { lng: '32.7846' }),
  )

  await importOnce()

  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:08:00']])
  expect(await observed('legacy_id')).toEqual([
    ['09:00:00', 700001],
    ['09:03:00', 700002],
    ['09:01:00', 700003],
    ['09:08:00', 700004],
  ])
})
