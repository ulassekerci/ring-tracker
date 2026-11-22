import { connect, createServer } from 'node:net'
import type { AddressInfo, Socket } from 'node:net'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test } from 'vitest'
import { createLogger } from './logger.ts'
import type { Logger } from './logger.ts'
import type { UpstreamAnswer } from './upstream.ts'

let db: TestDatabase
let loggers: Logger[] = []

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
  await Promise.all(loggers.map((logger) => logger.close()))
  loggers = []
})

/** A time of the day every made-up poll is on, from its HH:MM:SS. */
const at = (clock: string) => new Date(`2026-10-08T${clock}+03:00`)

/** The time `seconds` after 09:00:00, as HH:MM:SS. */
const after = (seconds: number) =>
  `09:${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

/** A vehicle as upstream serves it: the example of `docs/upstream.md`, with some of its fields changed. */
const served = (changes: object = {}) => ({
  lat: '39.907168',
  lng: '32.784343',
  addr: 'ODTU A1 Kapisi',
  dir: 0,
  sp: '15',
  clr: '#9600CD',
  ago: 0.2,
  key: 'YDYO - ODTU A1 Kapisi - purple',
  id: '06 DF 8064',
  stops: [],
  ...changes,
})

/** A logger writing to the test database. Each poll is made by hand, with its time and what upstream answers. */
function loggerPolledByHand(databaseUrl = db.url) {
  let time: Date
  let answer: () => Promise<UpstreamAnswer>
  const logger = createLogger({ databaseUrl, askUpstream: () => answer(), now: () => time })
  loggers.push(logger)

  const poll = (clock: string, next: typeof answer) => {
    time = at(clock)
    answer = next
    return logger.poll()
  }
  return {
    /** A poll that upstream answers with these vehicles. */
    poll: (clock: string, vehicles: unknown[]) =>
      poll(clock, async () => ({ status: 200, body: JSON.stringify(vehicles) })),
    /** A poll that upstream answers with this status and body. */
    pollAnswered: (clock: string, status: number, body: string) => poll(clock, async () => ({ status, body })),
    /** A poll that can't connect to upstream. */
    pollUnanswered: (clock: string) =>
      poll(clock, async () => {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })
      }),
  }
}

const observations = () => db.sql`select * from observations order by id`

/** A time as its HH:MM:SS of the day. */
const clockOf = (time: Date | null) => time && time.toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul' })

/** Each listing as its plate and its two times as HH:MM:SS, in the order they opened. */
async function listings() {
  const rows = await db.sql`select * from listings order by id`
  return rows.map((row) => [row.plate, clockOf(row.listed_at), clockOf(row.unlisted_at)])
}

/** The time of the last successful poll as Postgres holds it, as HH:MM:SS. */
async function lastSuccessfulPoll() {
  const [last] = await db.sql`select polled_at from last_successful_poll`
  return clockOf(last?.polled_at ?? null)
}

/** Each blind spot as its start and its end as HH:MM:SS, and why, in the order they were written. */
async function blindSpots() {
  const rows = await db.sql`select * from blind_spots order by id`
  return rows.map((row) => [clockOf(row.started_at), clockOf(row.ended_at), row.why])
}

test("a vehicle's first poll writes one observation: upstream's fields, the numeric ones as numbers", async () => {
  const logger = loggerPolledByHand()

  await logger.poll('09:00:00', [served()])

  expect(await observations()).toEqual([
    {
      id: 1,
      timestamp: at('09:00:00'),
      plate: '06 DF 8064',
      lat: 39.907168,
      lng: 32.784343,
      addr: 'ODTU A1 Kapisi',
      dir: 0,
      sp: 15,
      clr: '#9600CD',
      ago: 0.2,
      key: 'YDYO - ODTU A1 Kapisi - purple',
      legacy_id: null,
    },
  ])
})

/** Each observation's poll time as HH:MM:SS, with the fields a test names. */
async function observed(...fields: string[]) {
  const rows = await observations()
  return rows.map((row) => [clockOf(row.timestamp), ...fields.map((field) => row[field])])
}

test('a vehicle served again unchanged, while its `ago` climbs, writes nothing', async () => {
  const logger = loggerPolledByHand()

  await logger.poll('09:00:00', [served({ ago: 0.2 })])
  await logger.poll('09:00:01', [served({ ago: 0.2 })])
  await logger.poll('09:00:02', [served({ ago: 0.3 })])
  await logger.poll('09:00:08', [served({ ago: 0.4 })])

  expect(await observed('ago')).toEqual([['09:00:00', 0.2]])
})

test('a vehicle whose `ago` dropped since its previous poll has a new fix, which writes an observation', async () => {
  const logger = loggerPolledByHand()

  await logger.poll('09:00:00', [served({ ago: 0.2 })])
  await logger.poll('09:00:01', [served({ ago: 0.3 })])
  await logger.poll('09:00:02', [served({ ago: 0.4 })])
  // A parked vehicle's next fix: every other field as before, already 18 s old when upstream first serves it.
  await logger.poll('09:00:03', [served({ ago: 0.3 })])
  await logger.poll('09:00:04', [served({ ago: 0.3 })])

  expect(await observed('ago')).toEqual([
    ['09:00:00', 0.2],
    ['09:00:03', 0.3],
  ])
})

test.each([
  ['lat', '39.907170', 39.90717],
  ['lng', '32.784340', 32.78434],
  ['addr', 'Rektorluk', 'Rektorluk'],
  ['dir', 45, 45],
  ['sp', '0', 0],
  ['clr', '#A64D00', '#A64D00'],
  ['key', 'ODTU A1 Kapisi - Rektorluk - purple', 'ODTU A1 Kapisi - Rektorluk - purple'],
])('a vehicle whose `%s` changed while its `ago` climbs has a new fix too', async (field, changed, stored) => {
  const logger = loggerPolledByHand()

  await logger.poll('09:00:00', [served({ ago: 0.2 })])
  await logger.poll('09:00:01', [served({ ago: 0.3, [field]: changed })])
  await logger.poll('09:00:02', [served({ ago: 0.3, [field]: changed })])

  expect(await observed('ago', field)).toEqual([
    ['09:00:00', 0.2, expect.anything()],
    ['09:00:01', 0.3, stored],
  ])
})

test('a listing opens at the first poll showing the plate, and its row is written then, still open', async () => {
  const logger = loggerPolledByHand()

  await logger.poll('09:00:00', [])
  await logger.poll('09:00:01', [served({ id: '06 DF 8064' })])
  await logger.poll('09:00:02', [served({ id: '06 DF 8064' })])
  await logger.poll('09:00:03', [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:01', null],
    ['06 GE 5351', '09:00:03', null],
  ])
})

test('a listing closes on the 10th successful poll without the plate, with the last poll that showed it', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])
  await logger.poll(after(1), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  for (let without = 1; without <= 9; without++) await logger.poll(after(1 + without), [served({ id: '06 GE 5351' })])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:00', null],
  ])

  await logger.poll(after(11), [served({ id: '06 GE 5351' })])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:01'],
    ['06 GE 5351', '09:00:00', null],
  ])
})

test('an empty body is a successful poll with no vehicles', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served()])

  for (let without = 1; without <= 9; without++) await logger.pollAnswered(after(without), 200, '')
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])

  expect(await logger.pollAnswered(after(10), 200, '')).toEqual({ successful: true })
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:00']])
  expect(await observed()).toEqual([['09:00:00']])
})

const listed = JSON.stringify([served({ id: '06 GE 5351' })])

test.each([
  ['a non-200 answer', 503, listed],
  ['a body that is neither empty nor JSON', 200, '<html><body>Service unavailable</body></html>'],
  ['a JSON body that is not an array', 200, JSON.stringify({ vehicles: [served({ id: '06 GE 5351' })] })],
])('%s is a failed poll, and nothing is written for it', async (_, status, body) => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ id: '06 DF 8064' })])

  const result = await logger.pollAnswered(after(1), status, body)

  expect(result).toMatchObject({ successful: false, stoppedBy: 'upstream' })
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
  expect(await observed('plate')).toEqual([['09:00:00', '06 DF 8064']])
})

test('a poll that could not connect to upstream is a failed poll, and nothing is written for it', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served()])

  const result = await logger.pollUnanswered(after(1))

  expect(result).toMatchObject({ successful: false, stoppedBy: 'upstream' })
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
  expect(await observed()).toEqual([['09:00:00']])
})

test('a failed poll is not one of the 10 polls that close a listing', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served()])

  for (let without = 1; without <= 9; without++) await logger.poll(after(without), [])
  await logger.pollAnswered(after(10), 503, '')
  await logger.pollUnanswered(after(11))
  await logger.pollAnswered(after(12), 200, 'null')
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])

  await logger.poll(after(13), [])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:00']])
})

test('a vehicle shown again before its listing closes stays in the same listing, and the 10 polls start over', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ ago: 0.1 })])

  for (let without = 1; without <= 9; without++) await logger.poll(after(without), [])
  await logger.poll(after(10), [served({ ago: 0.3 })])
  for (let without = 1; without <= 9; without++) await logger.poll(after(10 + without), [])

  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
  // Unchanged but for an `ago` that climbed since its previous poll, so it had no new fix.
  expect(await observed()).toEqual([['09:00:00']])

  await logger.poll(after(20), [])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:10']])
})

test('a vehicle that upstream drops and lists again has two listings, and its first poll back writes an observation', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ ago: 0.1 })])
  await logger.poll(after(1), [served({ ago: 0.1 })])

  for (let without = 1; without <= 10; without++) await logger.poll(after(1 + without), [])
  await logger.poll(after(12), [served({ ago: 0.3 })])

  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:01'],
    ['06 DF 8064', '09:00:12', null],
  ])
  expect(await observed('ago')).toEqual([
    ['09:00:00', 0.1],
    ['09:00:12', 0.3],
  ])
})

test('every plate upstream lists is logged, also one `data/vehicles.json` does not have', async () => {
  const logger = loggerPolledByHand()

  await logger.poll(after(0), [served({ id: '06 GE 5351' }), served({ id: '34 ZZ 0001' })])

  expect(await observed('plate')).toEqual([
    ['09:00:00', '06 GE 5351'],
    ['09:00:00', '34 ZZ 0001'],
  ])
  expect(await listings()).toEqual([
    ['06 GE 5351', '09:00:00', null],
    ['34 ZZ 0001', '09:00:00', null],
  ])
})

test('an entry with no plate or no position is left out, and the rest of the poll is written', async () => {
  const logger = loggerPolledByHand()

  await logger.poll(after(0), [
    served({ id: undefined }),
    served({ id: '' }),
    served({ id: '06 GE 5351', lat: '' }),
    served({ id: '06 GE 5352', lng: null }),
    served({ id: '06 GE 5354', lat: 'north' }),
    'a vehicle',
    null,
    served({ id: '06 DF 8064' }),
  ])

  expect(await observed('plate')).toEqual([['09:00:00', '06 DF 8064']])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
})

test('a field upstream leaves out, or gives no number for where it has to be one, is stored empty', async () => {
  const logger = loggerPolledByHand()

  await logger.poll(after(0), [{ id: '06 DF 8064', lat: 39.907168, lng: '32.784343', dir: 'north', sp: '' }])

  expect(await observed('lat', 'lng', 'addr', 'dir', 'sp', 'clr', 'ago', 'key')).toEqual([
    ['09:00:00', 39.907168, 32.784343, null, null, null, null, null, null],
  ])
})

test('a plate one answer lists twice is one vehicle, as its last entry shows it', async () => {
  const logger = loggerPolledByHand()

  await logger.poll(after(0), [served({ sp: '15' }), served({ sp: '20' })])

  expect(await observed('sp')).toEqual([['09:00:00', 20]])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
})

/**
 * Listens on the logger's channel. The function it gives returns what each notification since its last
 * call carried, once everything sent before the call has arrived.
 */
async function listenForNotifications() {
  const carried: string[] = []
  let reached = () => {}
  const channel = await db.sql.listen('read_now', (payload) => carried.push(payload))
  const marker = await db.sql.listen('test_marker', () => reached())
  onTestFinished(async () => {
    await channel.unlisten()
    await marker.unlisten()
  })

  return async () => {
    // Notifications arrive in the order they were sent, so the marker comes after the logger's.
    const arrival = new Promise<void>((resolve) => (reached = resolve))
    await db.sql.notify('test_marker', '')
    await arrival
    return carried.splice(0)
  }
}

test('a notification that carries nothing goes out after a new fix, a listing opening and a listing closing', async () => {
  const notifications = await listenForNotifications()
  const logger = loggerPolledByHand()

  await logger.poll(after(0), [served({ ago: 0.1 })])
  expect(await notifications(), 'a listing opened').toEqual([''])

  await logger.poll(after(1), [served({ ago: 0.2 })])
  await logger.pollAnswered(after(2), 503, '')
  expect(await notifications(), 'nothing was written').toEqual([])

  await logger.poll(after(3), [served({ ago: 0 })])
  expect(await notifications(), 'a new fix').toEqual([''])

  for (let without = 1; without <= 9; without++) await logger.poll(after(3 + without), [])
  expect(await notifications(), 'nothing was written').toEqual([])

  await logger.poll(after(13), [])
  expect(await notifications(), 'a listing closed').toEqual([''])
})

/**
 * A way to the test database that a test can cut, as when Postgres stops: `url` stands in for the
 * database's own address, and leads to it until `cut` and again after `mend`.
 */
async function cuttableWayToPostgres() {
  const postgres = new URL(db.url)
  const sockets = new Set<Socket>()
  const server = createServer((near) => {
    const far = connect(Number(postgres.port), postgres.hostname)
    for (const [socket, other] of [[near, far], [far, near]] as const) {
      sockets.add(socket)
      socket.on('error', () => {})
      socket.on('close', () => {
        sockets.delete(socket)
        other.destroy()
      })
    }
    near.pipe(far).pipe(near)
  })
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  await listen(0)
  const { port } = server.address() as AddressInfo
  onTestFinished(() => void server.close())

  const url = new URL(db.url)
  url.hostname = '127.0.0.1'
  url.port = String(port)
  return {
    url: url.href,
    cut() {
      const closed = new Promise((resolve) => server.close(resolve))
      for (const socket of sockets) socket.destroy()
      return closed
    },
    mend: () => listen(port),
  }
}

test('a poll that can not be written to Postgres is lost, and the first poll once Postgres is back is written', async () => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [served({ id: '06 DF 8064', lat: '39.900000' })])

  await postgres.cut()
  for (let lost = 1; lost <= 8; lost++) {
    const vehicles = [served({ id: '06 DF 8064', lat: `39.9001${lost}` }), served({ id: '06 GE 5351' })]
    expect(await logger.poll(after(lost), vehicles)).toMatchObject({ successful: false, stoppedBy: 'postgres' })
  }
  await postgres.mend()
  await logger.poll(after(9), [served({ id: '06 DF 8064', lat: '39.900300' }), served({ id: '06 GE 5351' })])

  // Nothing of the lost polls is written later: not their fixes, and not the time a listing opened in them.
  expect(await observed('plate', 'lat')).toEqual([
    ['09:00:00', '06 DF 8064', 39.9],
    ['09:00:09', '06 DF 8064', 39.9003],
    ['09:00:09', '06 GE 5351', 39.907168],
  ])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:09', null],
  ])
  expect(await blindSpots()).toEqual([])
})

test('a poll with nothing new in it is lost too while Postgres can not be written to', async () => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [served()])

  await postgres.cut()
  expect(await logger.poll(after(1), [served()])).toMatchObject({ successful: false, stoppedBy: 'postgres' })
  await postgres.mend()

  expect(await lastSuccessfulPoll()).toBe('09:00:00')
})

test('Postgres unreachable for 37 s while upstream answers is a blind spot', async () => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [served({ id: '06 DF 8064' })])

  await postgres.cut()
  // Every 4th second's poll stands for the polls lost in between.
  for (let lost = 4; lost <= 36; lost += 4) await logger.poll(after(lost), [served({ id: '06 DF 8064' })])
  await postgres.mend()
  await logger.poll(after(37), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:37', 'postgres']])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:00'],
    ['06 DF 8064', '09:00:37', null],
    ['06 GE 5351', '09:00:37', null],
  ])
  expect(await observed('plate')).toEqual([
    ['09:00:00', '06 DF 8064'],
    ['09:00:37', '06 DF 8064'],
    ['09:00:37', '06 GE 5351'],
  ])
})

test('a listing whose closing could not be written to Postgres is closed by the next poll without the plate', async () => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [served()])
  for (let without = 1; without <= 9; without++) await logger.poll(after(without), [])

  await postgres.cut()
  await logger.poll(after(10), [])
  await postgres.mend()
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])

  await logger.poll(after(11), [])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', '09:00:00']])
})

test('the time of the last successful poll is kept in Postgres as the logger goes', async () => {
  const logger = loggerPolledByHand()
  expect(await lastSuccessfulPoll()).toBeNull()

  await logger.poll(after(0), [served()])
  expect(await lastSuccessfulPoll()).toBe('09:00:00')

  // A poll with nothing new in it is a successful one too.
  await logger.poll(after(1), [served()])
  await logger.pollAnswered(after(2), 200, '')
  expect(await lastSuccessfulPoll()).toBe('09:00:02')

  await logger.pollAnswered(after(3), 503, '')
  expect(await lastSuccessfulPoll()).toBe('09:00:02')
})

test('upstream failing for 37 s is a blind spot, written once by the first successful poll after it', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])
  await logger.poll(after(1), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  for (let failed = 1; failed <= 37; failed++) await logger.pollAnswered(after(1 + failed), 503, '')
  expect(await blindSpots()).toEqual([])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:00', null],
  ])

  await logger.poll(after(39), [served({ id: '06 DF 8064' })])
  await logger.poll(after(40), [served({ id: '06 DF 8064' })])

  expect(await blindSpots()).toEqual([['09:00:01', '09:00:39', 'upstream']])
  // The open listings are completed at the last successful poll before it, and the vehicle still listed gets a new one.
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:01'],
    ['06 GE 5351', '09:00:00', '09:00:01'],
    ['06 DF 8064', '09:00:39', null],
  ])
  // Its new listing's first poll writes an observation, though it is served unchanged.
  expect(await observed('plate')).toEqual([
    ['09:00:00', '06 DF 8064'],
    ['09:00:00', '06 GE 5351'],
    ['09:00:39', '06 DF 8064'],
  ])
})

test('upstream failing for 33 s leaves nothing in the record, and listings carry on', async () => {
  const notifications = await listenForNotifications()
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served({ ago: 0.2 })])
  await notifications()

  for (let failed = 1; failed <= 33; failed++) await logger.pollUnanswered(after(failed))
  await logger.poll(after(34), [served({ ago: 0.3 })])

  expect(await blindSpots()).toEqual([])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
  expect(await observed()).toEqual([['09:00:00']])
  expect(await notifications()).toEqual([])
})

test('a blind spot with no listing open, and no vehicle after it, writes its row and a notification goes out', async () => {
  const notifications = await listenForNotifications()
  const logger = loggerPolledByHand()
  await logger.pollAnswered(after(0), 200, '')

  for (let failed = 1; failed <= 37; failed++) await logger.pollUnanswered(after(failed))
  expect(await notifications()).toEqual([])
  expect(await logger.pollAnswered(after(38), 200, '')).toEqual({ successful: true })

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:38', 'upstream']])
  expect(await notifications()).toEqual([''])
  expect(await lastSuccessfulPoll()).toBe('09:00:38')
})

test.each([
  { first: 'upstream', then: 'postgres' },
  { first: 'postgres', then: 'upstream' },
] as const)("a blind spot's why is what stopped its first poll: $first, though $then stopped later ones", async ({ first }) => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [])

  const stopped = {
    upstream: (second: number) => logger.pollUnanswered(after(second)),
    async postgres(second: number) {
      await postgres.cut()
      const result = await logger.poll(after(second), [])
      await postgres.mend()
      return result
    },
  }
  const then = first === 'upstream' ? 'postgres' : 'upstream'
  for (let second = 1; second <= 3; second++) {
    expect(await stopped[first](second)).toMatchObject({ successful: false, stoppedBy: first })
  }
  for (let second = 4; second <= 36; second += 4) {
    expect(await stopped[then](second)).toMatchObject({ successful: false, stoppedBy: then })
  }
  await logger.poll(after(37), [])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:37', first]])
})

test('a logger killed and started 4 s later leaves no trace: the listings Postgres holds open carry on', async () => {
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served({ id: '06 DF 8064', ago: 0.2 }), served({ id: '06 GE 5351', ago: 0.1 })])
  await killed.poll(after(1), [served({ id: '06 DF 8064', ago: 0.2 }), served({ id: '06 GE 5351', ago: 0.1 })])

  const started = loggerPolledByHand()
  // 06 DF 8064 is served unchanged while its `ago` climbs, and 06 GE 5351 has a new fix.
  await started.poll(after(5), [served({ id: '06 DF 8064', ago: 0.3 }), served({ id: '06 GE 5351', ago: 0 })])
  await started.poll(after(6), [served({ id: '06 DF 8064', ago: 0.3 }), served({ id: '06 GE 5351', ago: 0 })])

  expect(await blindSpots()).toEqual([])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:00', null],
  ])
  expect(await observed('plate', 'ago')).toEqual([
    ['09:00:00', '06 DF 8064', 0.2],
    ['09:00:00', '06 GE 5351', 0.1],
    ['09:00:05', '06 GE 5351', 0],
  ])
})

test('a logger killed and started 35 s later leaves a blind spot from the last successful poll, with why `logger`', async () => {
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])
  await killed.poll(after(1), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  const started = loggerPolledByHand()
  await started.poll(after(36), [served({ id: '06 DF 8064' })])
  await started.poll(after(37), [served({ id: '06 DF 8064' })])

  expect(await blindSpots()).toEqual([['09:00:01', '09:00:36', 'logger']])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:01'],
    ['06 GE 5351', '09:00:00', '09:00:01'],
    ['06 DF 8064', '09:00:36', null],
  ])
  expect(await observed('plate')).toEqual([
    ['09:00:00', '06 DF 8064'],
    ['09:00:00', '06 GE 5351'],
    ['09:00:36', '06 DF 8064'],
  ])
})

test('why is `logger` when the blind spot had already started when the logger did, whatever stops its first polls', async () => {
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served()])

  const started = loggerPolledByHand()
  await started.pollUnanswered(after(35))
  await started.pollUnanswered(after(36))
  await started.poll(after(37), [served()])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:37', 'logger']])
})

test('why is what stopped the first poll when the logger started before the blind spot did', async () => {
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served()])

  const started = loggerPolledByHand()
  for (let second = 4; second <= 37; second++) await started.pollUnanswered(after(second))
  await started.poll(after(38), [served()])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:38', 'upstream']])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:00'],
    ['06 DF 8064', '09:00:38', null],
  ])
})

test('a listing a started logger carries on closes on its 10th poll without the plate, with the last successful poll before the start', async () => {
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])
  await killed.poll(after(1), [served({ id: '06 DF 8064' }), served({ id: '06 GE 5351' })])

  const started = loggerPolledByHand()
  for (let without = 1; without <= 9; without++) await started.poll(after(4 + without), [served({ id: '06 GE 5351' })])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:00', null],
  ])

  await started.poll(after(14), [served({ id: '06 GE 5351' })])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:01'],
    ['06 GE 5351', '09:00:00', null],
  ])
  expect(await blindSpots()).toEqual([])
})

test('a logger that starts while Postgres is unreachable carries on once it can read it', async () => {
  const postgres = await cuttableWayToPostgres()
  const killed = loggerPolledByHand()
  await killed.poll(after(0), [served({ ago: 0.2 })])

  await postgres.cut()
  const started = loggerPolledByHand(postgres.url)
  for (let second = 4; second <= 6; second++) {
    expect(await started.poll(after(second), [served({ ago: 0.3 })])).toMatchObject({ stoppedBy: 'postgres' })
  }
  await postgres.mend()
  await started.poll(after(7), [served({ ago: 0.3 })])

  expect(await blindSpots()).toEqual([])
  expect(await listings()).toEqual([['06 DF 8064', '09:00:00', null]])
  expect(await observed()).toEqual([['09:00:00']])
  expect(await lastSuccessfulPoll()).toBe('09:00:07')
})

test('a blind spot starts after 35 s without a successful poll', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served()])
  for (let failed = 1; failed <= 34; failed++) await logger.pollUnanswered(after(failed))

  await logger.poll(after(35), [served()])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:35', 'upstream']])
})

test('35 s in which a running logger made no poll is a blind spot with why `logger`', async () => {
  const logger = loggerPolledByHand()
  await logger.poll(after(0), [served()])

  await logger.poll(after(37), [served()])

  expect(await blindSpots()).toEqual([['09:00:00', '09:00:37', 'logger']])
})

test('each blind spot says why by itself, and starts at the last successful poll before it', async () => {
  const postgres = await cuttableWayToPostgres()
  const logger = loggerPolledByHand(postgres.url)
  await logger.poll(after(0), [served()])
  for (let failed = 1; failed <= 37; failed++) await logger.pollUnanswered(after(failed))
  await logger.poll(after(38), [served()])
  await logger.poll(after(39), [served()])

  await postgres.cut()
  for (let lost = 4; lost <= 36; lost += 4) await logger.poll(after(39 + lost), [served()])
  await postgres.mend()
  await logger.poll(after(76), [served()])

  expect(await blindSpots()).toEqual([
    ['09:00:00', '09:00:38', 'upstream'],
    ['09:00:39', '09:01:16', 'postgres'],
  ])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', '09:00:00'],
    ['06 DF 8064', '09:00:38', '09:00:39'],
    ['06 DF 8064', '09:01:16', null],
  ])
})
