import { execFile, spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { DateTime } from 'luxon'
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { loadData, ServiceTime } from '../data/load.ts'
import type { Data, ServiceDay } from '../data/load.ts'
import { reportText } from '../derivation/report.ts'
import { ntfyStandIn } from '../test/ntfy.ts'
import { nightlyRun } from './nightly-run.ts'
import type { NightlyRunOptions } from './nightly-run.ts'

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

/** A time of a table as a clock on campus shows it: `YYYY-MM-DD HH:MM:SS`. */
const clockOf = (time: Date) =>
  DateTime.fromJSDate(time, { zone: 'Europe/Istanbul' }).toFormat('yyyy-MM-dd HH:mm:ss')

/**
 * A nightly run as the timer starts it, at `startedAt`, with the files as committed or with `files`. It
 * finishes at `finishedAt`. With `days` it is a run by hand for those service days.
 */
function runAt(
  startedAt: string,
  options: { files?: Data; finishedAt?: string; days?: NightlyRunOptions['days'] } = {},
) {
  const { files = data, finishedAt = startedAt, days } = options
  const clocks = [startedAt]
  const now = () => DateTime.fromJSDate(at(clocks.pop() ?? finishedAt))
  return nightlyRun({ data: files, databaseUrl: db.url, now, days })
}

/** How many trips each service day has, in the order of the days. */
const tripsByDay = async () =>
  (await db.sql`select service_day::text as day, count(*)::int as trips from trips group by 1 order by 1`).map(
    ({ day, trips }) => [day, trips],
  )

/** The service days that have a fingerprint, in their order. */
const fingerprinted = async () =>
  (await db.sql`select service_day::text as day from service_day_fingerprints order by 1`).map(({ day }) => day)

/** When each run finished, in the order they did. */
const finishedRuns = async () =>
  (await db.sql`select finished_at from nightly_runs order by id`).map((row) => clockOf(row.finished_at))

test('a first run derives the service day that just ended, and keeps its fingerprint and a row saying when the run finished', async () => {
  // Tuesday the 10th is a weekday in semester, with 44 departures.
  await runAt('2026-03-11 06:05:00', { finishedAt: '2026-03-11 06:05:07' })

  expect(await tripsByDay()).toEqual([['2026-03-10', 44]])
  expect(await fingerprinted()).toEqual(['2026-03-10'])
  expect(await finishedRuns()).toEqual(['2026-03-11 06:05:07'])
})

/** What the files say of a service day, but for its date. */
type MadeUpDay = Pick<ServiceDay, 'noTimetable' | 'departures'>

const holiday: MadeUpDay = { noTimetable: { kind: 'holiday', name: 'Bayram' }, departures: [] }
const unknown: MadeUpDay = { noTimetable: { kind: 'unavailable' }, departures: [] }

/** A day with a made-up timetable: these departures, each a line's id and an HH:MM, in the order given. */
const timetable = (...departures: [line: string, time: string][]): MadeUpDay => ({
  noTimetable: null,
  departures: departures.map(([id, clock]) => {
    const time = ServiceTime.fromFormat(clock, 'HH:mm')!
    return {
      line: data.lines.find((line) => line.id === id)!,
      time,
      window: { from: time.minus({ minutes: 5 }), to: time.plus({ minutes: 10 }) },
    }
  }),
})

/** The files as committed, with these service days made up, by their dates. */
const withDays = (days: Record<string, MadeUpDay>): Data => ({
  ...data,
  serviceDay: (date) =>
    days[date] ? { ...data.serviceDay(date), dayType: 'weekday', ...days[date] } : data.serviceDay(date),
})

/** Each fingerprinted service day's fingerprint, by its date. */
const fingerprints = async () =>
  Object.fromEntries(
    (await db.sql`select service_day::text as day, fingerprint from service_day_fingerprints`).map(
      ({ day, fingerprint }) => [day, fingerprint],
    ),
  )

test('a fingerprint is what the day was derived with: holiday, unknown, or the day’s departure list', async () => {
  const files = withDays({
    '2026-03-09': holiday,
    '2026-03-10': unknown,
    '2026-03-11': timetable(
      ['yellow-red', '09:00'],
      ['blue', '18:00'],
      ['yellow-red', '09:20'],
      ['purple', '23:50'],
      ['purple', '00:30'],
    ),
    '2026-03-12': timetable(),
  })

  for (const morning of ['2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13']) {
    await runAt(`${morning} 06:05:00`, { files })
  }

  expect(await fingerprints()).toEqual({
    '2026-03-09': 'holiday',
    '2026-03-10': 'unknown',
    '2026-03-11': 'blue 18:00; purple 23:50 00:30; yellow-red 09:00 09:20',
    '2026-03-12': 'no departures',
  })
})

/** The first row of the record, by its table: one of this time. */
const recordBegins = {
  observations: (clock: string) =>
    db.sql`
      insert into observations (timestamp, plate, lat, lng)
      values (${at(clock)}, '06 BK 1001', 39.9, 32.78)`,
  listings: (clock: string) =>
    db.sql`
      insert into listings (plate, listed_at, unlisted_at)
      values ('06 BK 1001', ${at(clock)}, ${at(clock)})`,
  blind_spots: (clock: string) =>
    db.sql`insert into blind_spots (started_at, ended_at, why) values (${at(clock)}, ${at(clock)}, 'logger')`,
}

test.each(['observations', 'listings', 'blind_spots'] as const)(
  'a first run derives every past service day of the record, from the day of its first row: one of %s',
  async (table) => {
    // A Friday, at 05:00 on the 7th.
    await recordBegins[table]('2026-03-07 05:00:00')

    await runAt('2026-03-11 06:05:00')

    expect(await tripsByDay()).toEqual([
      ['2026-03-06', 44],
      ['2026-03-07', 16],
      ['2026-03-08', 16],
      ['2026-03-09', 44],
      ['2026-03-10', 44],
    ])
    expect(await fingerprinted()).toEqual([
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ])
    expect(await finishedRuns()).toHaveLength(1)
  },
)

/**
 * Marks service days as not derived again: each gets a trip that no timetable has, at 12:34, which goes when
 * the day is derived.
 */
async function mark(...days: string[]) {
  for (const day of days) {
    await db.sql`
      insert into trips (service_day, line, departure, status)
      values (${day}, 'yellow-red', ${at(`${day} 12:34:00`)}, 'ghost_bus')`
  }
}

/** The marked service days that still have their mark, in their order. */
const stillMarked = async () =>
  (
    await db.sql`
      select service_day::text as day from trips
      where to_char(departure at time zone 'Europe/Istanbul', 'HH24:MI') = '12:34' order by 1`
  ).map(({ day }) => day)

test('a run after a night that had none makes up the day that night missed, and leaves the days derived before as they are', async () => {
  await recordBegins.observations('2026-03-09 07:00:00')
  await runAt('2026-03-10 06:05:00')
  await mark('2026-03-09')

  // No run on the morning of the 11th.
  await runAt('2026-03-12 06:05:00')

  expect(await fingerprinted()).toEqual(['2026-03-09', '2026-03-10', '2026-03-11'])
  expect(await tripsByDay()).toEqual([
    ['2026-03-09', 45],
    ['2026-03-10', 44],
    ['2026-03-11', 44],
  ])
  expect(await stillMarked()).toEqual(['2026-03-09'])
})

const repoRoot = join(import.meta.dirname, '../../../..')

const editedDirs: string[] = []

afterEach(() => {
  for (const dir of editedDirs.splice(0)) rmSync(dir, { recursive: true })
})

/**
 * The files as committed with these changes made to a copy, each to one JSON file, loaded as the nightly run
 * loads them.
 */
function editedFiles(changes: Record<string, (json: any) => void>): Data {
  const dir = mkdtempSync(join(tmpdir(), 'ring-data-'))
  editedDirs.push(dir)
  cpSync(join(repoRoot, 'data'), dir, { recursive: true })
  for (const [file, change] of Object.entries(changes)) {
    const json = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    change(json)
    writeFileSync(join(dir, file), JSON.stringify(json))
  }
  return loadData(dir)
}

/** The first eleven service days of October 2026, all in semester: the 1st is a Thursday. */
const earlyOctober = Array.from({ length: 11 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)

test.each<{ edit: string; file: string; change: (json: any) => void; changes: string[]; to: RegExp }>([
  {
    edit: 'a temporary schedule entered',
    file: 'schedule.json',
    change: (schedule) => {
      schedule.temporary.push({
        name: 'Midterm week',
        start: '2026-10-05',
        end: '2026-10-09',
        weekdays: { 'yellow-red': ['09:00'] },
        weekends: {},
      })
      schedule.temporary.sort((a: any, b: any) => a.start.localeCompare(b.start))
    },
    changes: ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'],
    to: /^yellow-red 09:00$/,
  },
  {
    edit: 'a departure time of the default schedule’s weekends changed',
    file: 'schedule.json',
    change: (schedule) => (schedule.default.weekends['gray-day'][0] = '08:35'),
    changes: ['2026-10-03', '2026-10-04', '2026-10-10', '2026-10-11'],
    to: /^gray-day 08:35 09:30 /,
  },
  {
    edit: 'a holiday entered',
    file: 'schedule.json',
    change: (schedule) => {
      schedule.holidays.push({ name: 'Snow', start: '2026-10-07', end: '2026-10-08' })
      schedule.holidays.sort((a: any, b: any) => a.start.localeCompare(b.start))
    },
    changes: ['2026-10-07', '2026-10-08'],
    to: /^holiday$/,
  },
  {
    edit: 'the semester dates moved',
    file: 'semesters.json',
    change: (semesters) => {
      semesters.dates.find((semester: any) => semester.name === '2026-2027 Fall').start_date = '2026-10-05'
    },
    changes: ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'],
    to: /^unknown$/,
  },
])('$edit late is picked up by the next run, for the days it changes only', async ({ file, change, changes, to }) => {
  await recordBegins.observations('2026-10-01 07:00:00')
  await runAt('2026-10-12 06:05:00')
  await mark(...earlyOctober)

  await runAt('2026-10-13 06:05:00', { files: editedFiles({ [file]: change }) })

  expect(await stillMarked()).toEqual(earlyOctober.filter((day) => !changes.includes(day)))
  const after = await fingerprints()
  for (const day of changes) expect(after[day]).toMatch(to)
  expect(await fingerprinted()).toEqual([...earlyOctober, '2026-10-12'])
})

test('the report names the days a run derived, those that follow each other as one stretch', async () => {
  await recordBegins.observations('2026-10-01 07:00:00')
  await runAt('2026-10-12 06:05:00')

  // On the 12th a temporary schedule is entered for the week before.
  const midtermDay = timetable(['yellow-red', '09:00'])
  const midtermWeek = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09']
  const files = withDays(Object.fromEntries(midtermWeek.map((day) => [day, midtermDay])))
  const report = await runAt('2026-10-13 06:05:00', { files })

  expect(report.derivation.days).toEqual([...midtermWeek, '2026-10-12'])
  expect(reportText(report.derivation).split('\n')[0]).toBe(
    '2026-10-05..2026-10-09, 2026-10-12: 6 service days with a timetable, 0 with none.',
  )
})

test('a changed path, stop or polygon changes no fingerprint, so the next run leaves the past days as they were derived', async () => {
  await recordBegins.observations('2026-10-01 07:00:00')
  await runAt('2026-10-12 06:05:00')
  await mark(...earlyOctober)
  const before = await fingerprints()

  // Each moved north: the stop and the garage by about a metre, the path by a tenth of one.
  const north = (by: number) => (points: number[][]) => points.forEach((point) => (point[1]! += by))
  const files = editedFiles({
    'stops.json': (stops) => (stops.kolej.lat += 0.00001),
    'geojson/polygons/garage.geojson': (garage) => north(0.00001)(garage.geometry.coordinates[0]),
    'geojson/blue-ring.geojson': (path) => north(0.000001)(path.geometry.coordinates),
  })
  expect(files.stops.kolej).not.toEqual(data.stops.kolej)
  await runAt('2026-10-13 06:05:00', { files })

  expect(await stillMarked()).toEqual(earlyOctober)
  const after = await fingerprints()
  expect(earlyOctober.map((day) => after[day])).toEqual(earlyOctober.map((day) => before[day]))
})

test('run by hand for a range of service days, it derives every day in the range whatever its fingerprint, and no other day', async () => {
  await recordBegins.observations('2026-10-01 07:00:00')
  await runAt('2026-10-12 06:05:00')
  await mark(...earlyOctober)

  await runAt('2026-10-12 15:00:00', {
    days: { first: '2026-10-05', last: '2026-10-07' },
    finishedAt: '2026-10-12 15:00:09',
  })

  const inRange = ['2026-10-05', '2026-10-06', '2026-10-07']
  expect(await stillMarked()).toEqual(earlyOctober.filter((day) => !inRange.includes(day)))
  expect(await fingerprinted()).toEqual(earlyOctober)
  expect(await finishedRuns()).toEqual(['2026-10-12 06:05:00', '2026-10-12 15:00:09'])
})

test('a run by hand keeps the fingerprints of the days it derives, and the next run doesn’t derive them again', async () => {
  await runAt('2026-03-11 15:00:00', { days: { first: '2026-03-09', last: '2026-03-10' } })

  expect(await tripsByDay()).toEqual([
    ['2026-03-09', 44],
    ['2026-03-10', 44],
  ])
  expect(await fingerprinted()).toEqual(['2026-03-09', '2026-03-10'])

  await mark('2026-03-09', '2026-03-10')
  await runAt('2026-03-12 06:05:00')

  expect(await stillMarked()).toEqual(['2026-03-09', '2026-03-10'])
  expect(await fingerprinted()).toEqual(['2026-03-09', '2026-03-10', '2026-03-11'])
})

test('a day derived by hand from before the record begins is derived again when its timetable changes, and the days between it and the record never are', async () => {
  await recordBegins.observations('2026-03-09 07:00:00')
  await runAt('2026-03-10 15:00:00', { days: { first: '2026-03-02', last: '2026-03-02' } })

  await runAt('2026-03-11 06:05:00')

  expect(await fingerprinted()).toEqual(['2026-03-02', '2026-03-09', '2026-03-10'])

  await runAt('2026-03-12 06:05:00', { files: withDays({ '2026-03-02': holiday }) })

  expect(await fingerprints()).toMatchObject({ '2026-03-02': 'holiday' })
  expect(await fingerprinted()).toEqual(['2026-03-02', '2026-03-09', '2026-03-10', '2026-03-11'])
})

/** From here on, until the test ends, Postgres refuses the row that says a run finished. */
async function refuseFinishedRuns() {
  await db.sql`
    create function refuse() returns trigger language plpgsql as $$
    begin raise exception 'the disk is full'; end $$`
  await db.sql`create trigger refuse before insert on nightly_runs for each row execute function refuse()`
  return async () => {
    await db.sql`drop function if exists refuse cascade`
  }
}

test('a run that crashes writes nothing, and the next run makes up its days', async () => {
  await recordBegins.observations('2026-03-09 07:00:00')
  await runAt('2026-03-10 06:05:00')
  await mark('2026-03-09')
  const before = await fingerprints()
  expect(Object.keys(before)).toEqual(['2026-03-09'])

  // The morning of the 12th, after a morning with no run and a holiday entered late: three days to derive,
  // and the run crashes at its end.
  const mend = await refuseFinishedRuns()
  onTestFinished(mend)
  const files = withDays({ '2026-03-09': holiday })
  await expect(runAt('2026-03-12 06:05:00', { files })).rejects.toThrow('the disk is full')

  expect(await fingerprints()).toEqual(before)
  expect(await stillMarked()).toEqual(['2026-03-09'])
  expect(await tripsByDay()).toEqual([['2026-03-09', 45]])
  expect(await finishedRuns()).toEqual(['2026-03-10 06:05:00'])

  await mend()
  await runAt('2026-03-13 06:05:00', { files })

  expect(await tripsByDay()).toEqual([
    ['2026-03-10', 44],
    ['2026-03-11', 44],
    ['2026-03-12', 44],
  ])
  expect((await fingerprints())['2026-03-09']).toBe('holiday')
  expect(await finishedRuns()).toEqual(['2026-03-10 06:05:00', '2026-03-13 06:05:00'])
})

/**
 * Listens for the run's notification. The function it gives returns what each notification since its last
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
    // Notifications arrive in the order they were sent, so the marker comes after the run's.
    const arrival = new Promise<void>((resolve) => (reached = resolve))
    await db.sql.notify('test_marker', '')
    await arrival
    return carried.splice(0)
  }
}

test('a run sends one notification that carries nothing when it finishes, and none when it crashes', async () => {
  const notifications = await listenForNotifications()

  await runAt('2026-03-11 06:05:00')

  expect(await notifications()).toEqual([''])

  onTestFinished(await refuseFinishedRuns())
  await expect(runAt('2026-03-12 06:05:00')).rejects.toThrow('the disk is full')

  expect(await notifications()).toEqual([])
})

/** How long a test that runs the command may take, in ms: a start takes over a second while every test runs. */
const commandTimeout = 30_000

/**
 * Runs `pnpm nightly-run` at the repo root with these service days, as the user does by hand, with the test
 * database in the environment. `NTFY_URL` is set to nothing unless `changes` gives it, so that `.env` doesn't.
 */
function runCommand(
  days: string[],
  changes: NodeJS.ProcessEnv = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, DATABASE_URL: db.url, NTFY_URL: '', ...changes }
  return new Promise((resolve) => {
    execFile('pnpm', ['--silent', 'nightly-run', ...days], { cwd: repoRoot, env }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    })
  })
}

/** The service day that just ended by the clock of this machine. A service day starts at 06:00 on campus. */
const justEndedNow = () => DateTime.now().setZone('Europe/Istanbul').minus({ hours: 6, days: 1 }).toISODate()

test('pnpm nightly-run with no day is the run the timer starts: it derives the service day that just ended', async () => {
  const before = justEndedNow()

  const { code, stdout, stderr } = await runCommand([])

  // The run may have started just before 06:00.
  const [derived] = await fingerprinted()
  expect([before, justEndedNow()]).toContain(derived)
  expect(await fingerprinted()).toHaveLength(1)
  expect(await finishedRuns()).toHaveLength(1)
  expect(stderr).toBe('')
  expect(stdout.startsWith(`${derived}: `)).toBe(true)
  expect(stdout).toMatch(/\nThe run took \d+ s\.\n$/)
  expect(code).toBe(0)
}, commandTimeout)

test('pnpm nightly-run with two days derives every day from the first to the last, and prints how each line’s departures came out, the replay’s report and how long the run took', async () => {
  const { code, stdout, stderr } = await runCommand(['2026-03-10', '2026-03-14'])

  expect(stderr).toBe('')
  const printed = stdout.split('\n')
  // Nothing is in the record, so no vehicle drove a departure.
  expect(printed.slice(0, 9)).toEqual([
    '2026-03-10..2026-03-14: 5 service days with a timetable, 0 with none.',
    '                   departures  tracked  arrived  lost  ghost bus  blind',
    'Sarı-Kırmızı Ring         104        0        0     0        104      0',
    'Kahverengi Ring            24        0        0     0         24      0',
    'Lacivert Ring              20        0        0     0         20      0',
    'Mor Ring                   28        0        0     0         28      0',
    'Gri Ring Sabah             11        0        0     0         11      0',
    'Gri Ring Akşam              5        0        0     0          5      0',
    'all                       192        0        0     0        192      0',
  ])
  // The replay's report, as two tables: each a first line, a heading, each of the six lines in semester and out
  // of it, and all.
  expect(printed).toHaveLength(9 + 15 + 15 + 3)
  expect(printed[9]).toMatch(
    /^The replay of \d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d, each tracked trip as a ghost bus and as a tracked bus, /,
  )
  expect(printed[11]).toBe(
    "Sarı-Kırmızı Ring  in semester                 0                                                                don't show",
  )
  // No trip was scored, so the factors have nothing to be fitted on and no arrival is inside a range or outside it.
  expect(printed[24]).toMatch(/^The ranges of those estimates, by their factors, f_low \/ f_high, /)
  expect(printed[26]).toMatch(/^Sarı-Kırmızı Ring  in semester( +1\.00 \/ 1\.00 pooled){4} *$/)
  expect(printed[38]).toMatch(/^all( +1\.00 \/ 1\.00){4} *$/)
  expect(printed.slice(-3)).toEqual([
    expect.stringMatching(/^The replay took \d+ s\.$/),
    expect.stringMatching(/^The run took \d+ s\.$/),
    '',
  ])
  expect(code).toBe(0)
  expect(await fingerprinted()).toEqual(['2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14'])
}, commandTimeout)

test('pnpm nightly-run with one day derives that day', async () => {
  // In Ramazan Bayramı.
  const { stdout } = await runCommand(['2026-03-19'])

  expect(stdout.split('\n').slice(0, 2)).toEqual([
    '2026-03-19: 0 service days with a timetable, 1 with none.',
    'No departures.',
  ])
  expect(await fingerprints()).toEqual({ '2026-03-19': 'holiday' })
}, commandTimeout)

/** Kahverengi in semester showed estimates before the run, with 25 scored trips. */
const brownShowedEstimates = () => db.sql`
  insert into replay_results (line, in_semester, scored_trips, estimates_show) values ('brown', true, 25, true)`

const brownStops = 'Kahverengi Ring stops showing estimates in semester, with 0 scored trips.'

test('pnpm nightly-run sends a message through ntfy for each line and semester status that starts or stops showing estimates, and prints it', async () => {
  await brownShowedEstimates()
  await db.sql`
    insert into replay_results (line, in_semester, scored_trips, estimates_show) values ('purple', false, 1, true)`
  const ntfy = await ntfyStandIn()

  // Nothing is in the record, so the replay scores no trip.
  const { code, stdout, stderr } = await runCommand(['2026-03-10'], { NTFY_URL: ntfy.url })

  const purpleStops = 'Mor Ring stops showing estimates out of semester, with 0 scored trips.'
  expect(ntfy.messages).toEqual([brownStops, purpleStops])
  expect(stdout).toMatch(
    new RegExp(`\\nThe run took \\d+ s\\.\\nSent to ntfy: ${brownStops}\\nSent to ntfy: ${purpleStops}\\n$`),
  )
  expect(stderr).toBe('')
  expect(code).toBe(0)
}, commandTimeout)

test('a message ntfy doesn’t take leaves the run finished, and it says why', async () => {
  await brownShowedEstimates()
  const ntfy = await ntfyStandIn({ status: 500 })

  const { code, stderr } = await runCommand(['2026-03-10'], { NTFY_URL: ntfy.url })

  expect(stderr).toBe(
    `nightly run: not sent to ntfy: ${brownStops} ntfy answered with 500: the stand-in refuses it\n`,
  )
  expect(code).toBe(0)
  expect(await finishedRuns()).toHaveLength(1)
}, commandTimeout)

test('pnpm nightly-run with more than two days, or with something that isn’t one, says what is wrong and exits with 1', async () => {
  const three = await runCommand(['2026-03-10', '2026-03-11', '2026-03-12'])

  expect(three.stdout).toBe('')
  expect(three.stderr).toContain(
    'Error: run it as: pnpm nightly-run [<first service day> [<last service day>]]',
  )
  expect(three.code).toBe(1)

  const wrong = await runCommand(['yesterday'])

  expect(wrong.stderr).toContain('Error: "yesterday" is not a service day: expected a date as YYYY-MM-DD')
  expect(wrong.code).toBe(1)
  expect(await finishedRuns()).toEqual([])
}, commandTimeout)

test('with the database’s address not set, the command says so and exits with 1', async () => {
  // Set to nothing, so that `.env` doesn't give it.
  const { code, stdout, stderr } = await runCommand(['2026-03-10'], { DATABASE_URL: '' })

  expect(stdout).toBe('')
  expect(stderr).toContain('Error: DATABASE_URL is not set')
  expect(code).toBe(1)
}, commandTimeout)

test('a run cut off mid-way writes nothing, and the next run makes up its days', async () => {
  await recordBegins.observations('2026-03-09 07:00:00')

  const connection = await db.sql.begin(async (holding) => {
    // The run is held at its last row, with every day derived and written.
    await holding`lock table nightly_runs in access exclusive mode`
    const script = join(repoRoot, 'apps/backend/src/nightly-run/main.ts')
    const run = spawn(process.execPath, [script, '2026-03-09', '2026-03-10'], {
      env: { ...process.env, DATABASE_URL: db.url },
      stdio: 'ignore',
    })
    onTestFinished(() => void run.kill('SIGKILL'))
    const ended = new Promise<string | null>((resolve) => run.once('exit', (_code, signal) => resolve(signal)))
    const held = await vi.waitFor(
      async () => {
        // Asked on another connection: a transaction sees who waits as of its first look.
        const [waiting] = await db.sql<{ pid: number }[]>`
          select pid from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`
        expect(waiting).toBeDefined()
        return waiting!.pid
      },
      { timeout: 20_000, interval: 50 },
    )

    run.kill('SIGKILL')
    expect(await ended).toBe('SIGKILL')
    return held
  })
  // Postgres drops what the run wrote when it finds that nobody is there to commit it.
  await vi.waitFor(
    async () => expect(await db.sql`select from pg_stat_activity where pid = ${connection}`).toHaveLength(0),
    { timeout: 20_000, interval: 50 },
  )

  expect(await tripsByDay()).toEqual([])
  expect(await fingerprinted()).toEqual([])
  expect(await finishedRuns()).toEqual([])

  await runAt('2026-03-11 06:05:00')

  expect(await tripsByDay()).toEqual([
    ['2026-03-09', 44],
    ['2026-03-10', 44],
  ])
  expect(await fingerprinted()).toEqual(['2026-03-09', '2026-03-10'])
  expect(await finishedRuns()).toEqual(['2026-03-11 06:05:00'])
}, commandTimeout)
