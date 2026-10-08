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
  await db.sql`truncate observations, listings restart identity`
})

afterEach(async () => {
  await Promise.all(loggers.map((logger) => logger.close()))
  loggers = []
})

/** A time of the day every made-up poll is on, from its HH:MM:SS. */
const at = (clock: string) => new Date(`2026-10-08T${clock}+03:00`)

/** The time `seconds` after 09:00:00, as HH:MM:SS. */
const after = (seconds: number) => `09:00:${String(seconds).padStart(2, '0')}`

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
  for (let lost = 1; lost <= 12; lost++) {
    const vehicles = [served({ id: '06 DF 8064', lat: `39.9001${lost}` }), served({ id: '06 GE 5351' })]
    expect(await logger.poll(after(lost), vehicles)).toMatchObject({ successful: false, stoppedBy: 'postgres' })
  }
  await postgres.mend()
  await logger.poll(after(13), [served({ id: '06 DF 8064', lat: '39.900300' }), served({ id: '06 GE 5351' })])

  // Nothing of the lost polls is written later: not their fixes, and not the time a listing opened in them.
  expect(await observed('plate', 'lat')).toEqual([
    ['09:00:00', '06 DF 8064', 39.9],
    ['09:00:13', '06 DF 8064', 39.9003],
    ['09:00:13', '06 GE 5351', 39.907168],
  ])
  expect(await listings()).toEqual([
    ['06 DF 8064', '09:00:00', null],
    ['06 GE 5351', '09:00:13', null],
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
