import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import { DateTime } from 'luxon'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { loadData } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import { nightlyRun } from '../nightly-run/nightly-run.ts'
import { clockAt } from '../test/clock.ts'
import { ntfyStandIn } from '../test/ntfy.ts'
import { nightlyRunReminder, timetableReminder } from './morning-check.ts'

const repoRoot = join(import.meta.dirname, '../../../..')

const editedDirs: string[] = []

afterEach(() => {
  for (const dir of editedDirs.splice(0)) rmSync(dir, { recursive: true })
})

/** The files as committed with these changes made to a copy, each to one JSON file, loaded as the check loads them. */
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

/** A time on campus, from its `YYYY-MM-DD HH:MM:SS`. */
const at = (clock: string) => DateTime.fromISO(`${clock.replace(' ', 'T')}+03:00`)

/** The temporary entries as committed, but for those named. */
const without =
  (...names: string[]) =>
  (schedule: any) => {
    schedule.temporary = schedule.temporary.filter((entry: any) => !names.includes(entry.name))
  }

/** 2026 as it was before June's and July's entries: nothing entered from the end of Spring to Summer School. */
const beforeJunesAndJulys = () => editedFiles({ 'schedule.json': without('June 2026', 'July 2026') })

test('the morning before a stretch with no timetable entered, the check names the stretch', () => {
  const files = beforeJunesAndJulys()

  // Friday 19 June is Spring's last day, and Summer School starts on Monday 13 July.
  expect(timetableReminder(files, at('2026-06-19 09:00:00'))).toBe(
    "No timetable for Sat 20 Jun – Sun 12 Jul. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only.",
  )
  expect(timetableReminder(files, at('2026-06-18 09:00:00'))).toBeNull()
})

test('every morning inside the stretch it names the whole stretch again, and past days never remind', () => {
  const files = beforeJunesAndJulys()
  const named = (clock: string) => timetableReminder(files, at(clock))?.split('.')[0]

  for (const clock of ['2026-06-20 09:00:00', '2026-07-01 09:00:00', '2026-07-12 09:00:00']) {
    expect(named(clock)).toBe('No timetable for Sat 20 Jun – Sun 12 Jul')
  }
  // Summer School runs from 13 July.
  expect(named('2026-07-13 09:00:00')).toBeUndefined()
})

test('once an entry covers the stretch it stops, and an entry that covers part of it leaves the rest a stretch of its own', () => {
  // The files as committed: June has `default: true` and July `unknown: true`.
  const committed = loadData()

  expect(timetableReminder(committed, at('2026-06-19 09:00:00'))).toBeNull()
  expect(timetableReminder(committed, at('2026-06-25 09:00:00'))).toBeNull()

  const withJunes = editedFiles({ 'schedule.json': without('July 2026') })
  expect(timetableReminder(withJunes, at('2026-06-25 09:00:00'))).toBeNull()
  // The morning before the rest begins.
  expect(timetableReminder(withJunes, at('2026-06-30 09:00:00'))?.split('.')[0]).toBe(
    'No timetable for Wed 1 Jul – Sun 12 Jul',
  )
})

test('a stretch ends the day before the next semester or temporary entry starts, and with neither after it has no end', () => {
  // Fall 2026-2027 starts on Monday 28 September.
  const withoutSeptembers = editedFiles({ 'schedule.json': without('September 2026') })
  expect(timetableReminder(withoutSeptembers, at('2026-09-13 09:00:00'))?.split('.')[0]).toBe(
    'No timetable for Mon 14 Sep – Sun 27 Sep',
  )

  const nothingLater = editedFiles({
    'schedule.json': without(
      'June 2026',
      'July 2026',
      'Summer School 2026',
      'September 2026',
      'Cumhuriyet Bayramı Arifesi 2026',
      'Cumhuriyet Bayramı 2026',
    ),
    'semesters.json': (semesters) => {
      semesters.dates = semesters.dates.filter((semester: any) => semester.end_date <= '2026-06-19')
    },
  })
  expect(timetableReminder(nothingLater, at('2026-06-19 09:00:00'))).toBe(
    "No timetable from Sat 20 Jun on. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only.",
  )
  expect(timetableReminder(nothingLater, at('2026-10-12 09:00:00'))?.split('.')[0]).toBe(
    'No timetable from Sat 20 Jun on',
  )
})

test('it comes when next year’s semester dates are missing, as their days are out of semester', () => {
  // Nothing listed or entered after Spring 2026-2027, which ends on Saturday 19 June 2027.
  const upToSpring2027 = editedFiles({
    'semesters.json': (semesters) => {
      semesters.dates = semesters.dates.filter((semester: any) => semester.end_date <= '2027-06-19')
    },
    'schedule.json': (schedule) => {
      schedule.temporary = schedule.temporary.filter((entry: any) => entry.start <= '2027-06-19')
    },
  })
  expect(timetableReminder(upToSpring2027, at('2027-06-19 09:00:00'))?.split('.')[0]).toBe(
    'No timetable from Sun 20 Jun on',
  )

  // Summer School and September have their entries, and Fall 2026-2027 isn't listed or entered yet.
  const withoutFall = editedFiles({
    'semesters.json': (semesters) => {
      semesters.dates = semesters.dates.filter((semester: any) => semester.end_date <= '2026-06-19')
    },
    'schedule.json': without('Cumhuriyet Bayramı Arifesi 2026', 'Cumhuriyet Bayramı 2026'),
  })
  expect(timetableReminder(withoutFall, at('2026-09-26 09:00:00'))).toBeNull()
  expect(timetableReminder(withoutFall, at('2026-09-27 09:00:00'))?.split('.')[0]).toBe(
    'No timetable from Mon 28 Sep on',
  )
})

test('a holiday inside a stretch doesn’t end it, and one at either end isn’t named in it', () => {
  const files = editedFiles({
    'schedule.json': (schedule) => {
      without('June 2026', 'July 2026')(schedule)
      schedule.holidays.push(
        { name: 'At the start', start: '2026-06-20', end: '2026-06-22' },
        { name: 'Inside', start: '2026-07-01', end: '2026-07-01' },
        { name: 'At the end', start: '2026-07-11', end: '2026-07-12' },
      )
    },
  })
  const named = (clock: string) => timetableReminder(files, at(clock))?.split('.')[0]

  // Tomorrow is a holiday.
  expect(named('2026-06-19 09:00:00')).toBeUndefined()
  for (const clock of ['2026-06-22 09:00:00', '2026-06-30 09:00:00', '2026-07-01 09:00:00', '2026-07-10 09:00:00']) {
    expect(named(clock)).toBe('No timetable for Tue 23 Jun – Fri 10 Jul')
  }
  expect(named('2026-07-11 09:00:00')).toBeUndefined()
})

test('a stretch of one day is named by that day', () => {
  // Fall 2025-2026 ends on Saturday 17 January, and Semester Break 2026 starts on Monday 19 January.
  expect(timetableReminder(loadData(), at('2026-01-17 09:00:00'))?.split('.')[0]).toBe('No timetable for Sun 18 Jan')
})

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

/** A nightly run at this time on campus, as the timer starts it, or by hand for `days`. */
const runAt = (clock: string, days?: { first: string; last: string }) =>
  nightlyRun({ data: loadData(), databaseUrl: db.url, now: () => at(clock), days })

/** What the check says of the nightly run at this time on campus. */
const nightlyAt = (clock: string) => nightlyRunReminder(db.url, at(clock))

test('when no nightly run has finished since 06:00, the check says so, with the last day the finished history holds', async () => {
  // Monday's run derives Sunday 4 October, and Tuesday's doesn't finish.
  await runAt('2026-10-05 06:05:00')

  expect(await nightlyAt('2026-10-05 09:00:00')).toBeNull()
  expect(await nightlyAt('2026-10-06 09:00:00')).toBe(
    "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.",
  )
  // And every morning until one finishes.
  expect(await nightlyAt('2026-10-07 09:00:00')).toBe(
    "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.",
  )
  await runAt('2026-10-08 06:05:00')
  expect(await nightlyAt('2026-10-08 09:00:00')).toBeNull()
  expect(await nightlyAt('2026-10-09 09:00:00')).toBe(
    "The nightly run didn't finish this morning. The map is still using history up to Wed 7 Oct.",
  )
})

test('a run by hand that finished since 06:00 counts, and one that finished before doesn’t', async () => {
  await runAt('2026-10-05 05:30:00', { first: '2026-09-28', last: '2026-10-02' })
  expect(await nightlyAt('2026-10-05 09:00:00')).toBe(
    "The nightly run didn't finish this morning. The map is still using history up to Fri 2 Oct.",
  )

  await runAt('2026-10-05 08:00:00', { first: '2026-09-28', last: '2026-10-02' })
  expect(await nightlyAt('2026-10-05 09:00:00')).toBeNull()
})

test('with no finished run at all, it says the map has no history', async () => {
  expect(await nightlyAt('2026-10-05 09:00:00')).toBe(
    "The nightly run didn't finish this morning. No run has finished yet, so the map shows no estimates.",
  )
})

/** How long a test that runs the command may take, in ms: a start takes over a second while every test runs. */
const commandTimeout = 30_000

/**
 * Runs `pnpm morning-check` at the repo root, as the backend's timer does and the user does by hand, with the
 * test database in the environment and a clock that shows this time on campus. `NTFY_URL` is set to nothing
 * unless `changes` gives it, so that `.env` doesn't.
 */
function runCommand(
  clock: string,
  changes: NodeJS.ProcessEnv = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, DATABASE_URL: db.url, NTFY_URL: '', ...clockAt(clock), ...changes }
  return new Promise((resolve) => {
    execFile('pnpm', ['--silent', 'morning-check'], { cwd: repoRoot, env }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    })
  })
}

// On Saturday 17 January 2026, the last day of Fall 2025-2026, in the files as committed. Semester Break 2026
// starts on Monday 19 January.
const lastDayOfFall = '2026-01-17 09:00:00'
const noTimetable =
  "No timetable for Sun 18 Jan. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only."
const noRun = "The nightly run didn't finish this morning. No run has finished yet, so the map shows no estimates."

test('pnpm morning-check sends what it finds to ntfy, the timetable first, and prints each message it sent', async () => {
  const ntfy = await ntfyStandIn()

  // No run has finished.
  const { code, stdout, stderr } = await runCommand(lastDayOfFall, { NTFY_URL: ntfy.url })

  expect(ntfy.messages).toEqual([noTimetable, noRun])
  expect(stdout).toBe(`Sent to ntfy: ${noTimetable}\nSent to ntfy: ${noRun}\n`)
  expect(stderr).toBe('')
  expect(code).toBe(0)
}, commandTimeout)

test('with nothing to send it sends nothing, and says so', async () => {
  const ntfy = await ntfyStandIn()
  await db.sql`insert into nightly_runs (finished_at) values (${new Date('2026-10-12T06:05:40+03:00')})`

  const { code, stdout } = await runCommand('2026-10-12 09:00:00', { NTFY_URL: ntfy.url })

  expect(ntfy.messages).toEqual([])
  expect(stdout).toBe('Nothing to send.\n')
  expect(code).toBe(0)
}, commandTimeout)

test('when ntfy doesn’t take a message, the command says why, still sends the other, and exits with 1', async () => {
  const ntfy = await ntfyStandIn({ status: 500 })

  const { code, stderr } = await runCommand(lastDayOfFall, { NTFY_URL: ntfy.url })

  expect(stderr).toBe(
    `09:00 check: not sent to ntfy: ${noTimetable} ntfy answered with 500: the stand-in refuses it\n` +
      `09:00 check: not sent to ntfy: ${noRun} ntfy answered with 500: the stand-in refuses it\n`,
  )
  expect(code).toBe(1)
}, commandTimeout)

test('when ntfy can’t be reached, the command says so and exits with 1', async () => {
  // A port nothing listens on.
  const closed = createServer()
  await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
  const { port } = closed.address() as AddressInfo
  await new Promise((resolve) => closed.close(resolve))

  const { code, stderr } = await runCommand(lastDayOfFall, { NTFY_URL: `http://127.0.0.1:${port}/ring-test` })

  expect(stderr).toBe(
    `09:00 check: not sent to ntfy: ${noTimetable} ntfy can't be reached: connect ECONNREFUSED 127.0.0.1:${port}\n` +
      `09:00 check: not sent to ntfy: ${noRun} ntfy can't be reached: connect ECONNREFUSED 127.0.0.1:${port}\n`,
  )
  expect(code).toBe(1)
}, commandTimeout)

test('with the ntfy address not set, it prints what it would have sent', async () => {
  const { code, stdout } = await runCommand(lastDayOfFall)

  expect(stdout).toBe(`Not sent, as NTFY_URL is not set: ${noTimetable}\nNot sent, as NTFY_URL is not set: ${noRun}\n`)
  expect(code).toBe(0)
}, commandTimeout)
