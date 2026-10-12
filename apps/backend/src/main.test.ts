import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import type { LiveResponse } from '@ring/types'
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { clockAt } from './test/clock.ts'
import { ntfyStandIn } from './test/ntfy.ts'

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

/**
 * Starts the backend as a process reading the test database, and gives where it answers. `printed` takes
 * every line it prints from then on, and every line of a process it starts.
 */
async function startBackend(changes: NodeJS.ProcessEnv = {}, printed: string[] = []): Promise<string> {
  const backend = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(import.meta.dirname, '..'),
    // Any free port. `NTFY_URL` set to nothing, so that `.env` doesn't give it: no test reaches ntfy itself.
    env: { ...process.env, DATABASE_URL: db.url, PORT: '0', NTFY_URL: '', ...changes },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  onTestFinished(() => void backend.kill('SIGKILL'))
  createInterface(backend.stderr).on('line', (line) => printed.push(line))
  const lines = createInterface(backend.stdout)
  return new Promise((resolve, reject) => {
    lines.on('line', (line) => {
      const port = /listening on port (\d+)/.exec(line)?.[1]
      if (port) resolve(`http://127.0.0.1:${port}`)
      else printed.push(line)
    })
    lines.on('close', () => reject(new Error('the backend stopped before it listened')))
  })
}

/** A successful poll now, as the logger notes one each second. */
async function polled() {
  await db.sql`
    insert into last_successful_poll (polled_at) values (now())
    on conflict (only_row) do update set polled_at = excluded.polled_at`
}

/**
 * A new fix of the one vehicle now, at this latitude. The logger notifies of one in the write's transaction.
 */
async function fix(lat: number, { notified }: { notified: boolean }) {
  await db.sql.begin(async (tx) => {
    await tx`
      insert into observations (timestamp, plate, lat, lng, ago)
      values (now(), '06 DF 8064', ${lat}, 32.784343, 0)`
    if (notified) await tx`select pg_notify('read_now', '')`
  })
}

/** How long the backend takes to serve the vehicle at this latitude, in ms. */
async function servedAfter(backend: string, lat: number): Promise<number> {
  const asked = performance.now()
  await vi.waitFor(
    async () => {
      await polled()
      const live = (await (await fetch(`${backend}/live`)).json()) as LiveResponse
      expect(live.vehicles).toEqual([expect.objectContaining({ lat })])
    },
    { timeout: 8000, interval: 50 },
  )
  return performance.now() - asked
}

test('started as a process, it rebuilds today and serves it, reads on a notification at once, and reads a row without one within 3 s', async () => {
  await db.sql`insert into listings (plate, listed_at) values ('06 DF 8064', now())`
  await fix(39.907, { notified: false })
  await polled()
  const backend = await startBackend()

  await servedAfter(backend, 39.907)
  expect((await fetch(`${backend}/health`)).status).toBe(200)

  // Notified, a row is served by the next refresh, which is at most a second away. Were it only for the read
  // every 3 s, four in a row would seldom all be this quick.
  for (const lat of [39.9071, 39.9072, 39.9073, 39.9074]) {
    await fix(lat, { notified: true })
    expect(await servedAfter(backend, lat)).toBeLessThan(1500)
  }

  // A row whose notification was lost.
  await fix(39.9075, { notified: false })
  expect(await servedAfter(backend, 39.9075)).toBeLessThan(4500)
}, 30_000)

test('started as a process, it sends an unchanged answer with no body and with its time', async () => {
  await polled()
  const backend = await startBackend()
  await vi.waitFor(async () => expect((await fetch(`${backend}/live`)).status).toBe(200), { timeout: 8000 })

  const whole = await fetch(`${backend}/live`, { headers: { Origin: 'https://ringnerede.com' } })
  expect(await whole.json()).toMatchObject({ vehicles: [] })
  const unchanged = await fetch(`${backend}/live`, {
    headers: { Origin: 'https://ringnerede.com', 'If-None-Match': whole.headers.get('ETag')! },
  })

  expect(unchanged.status).toBe(304)
  expect(await unchanged.text()).toBe('')
  for (const answer of [whole, unchanged]) {
    expect(Math.abs(Date.parse(answer.headers.get('Date')!) - Date.now())).toBeLessThan(2000)
    expect(answer.headers.get('Access-Control-Expose-Headers')).toBe('Date')
  }
}, 15_000)

/**
 * Starts the backend as a process whose clock shows this time on campus when it starts, as does the clock of
 * a process it starts.
 */
function startBackendAt(clock: string, printed: string[], changes: NodeJS.ProcessEnv = {}): Promise<string> {
  return startBackend({ ...clockAt(clock), ...changes }, printed)
}

test('at 06:05 it starts the nightly run as its own process, and keeps answering', async () => {
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 06:04:56', printed)

  await vi.waitFor(
    async () => {
      expect((await fetch(`${backend}/health`)).status).toBe(200)
      expect(printed).toContain('backend: the nightly run finished')
    },
    { timeout: 25_000, interval: 100 },
  )

  expect(printed).toContain('2026-03-10: 1 service day with a timetable, 0 with none.')
  expect(await db.sql`select service_day::text as day from service_day_fingerprints`).toEqual([
    { day: '2026-03-10' },
  ])
  expect(await db.sql`select from nightly_runs`).toHaveLength(1)

  // It started with no finished run, and loads what this one left without restarting.
  const loads = () => printed.filter((line) => /no nightly run has finished|history loaded/.test(line))
  await vi.waitFor(() => expect(loads()).toHaveLength(2), { timeout: 8000, interval: 100 })
  expect(loads()).toEqual([
    'backend: no nightly run has finished, so no line shows estimates',
    expect.stringMatching(/^backend: history loaded from nightly run 1: 0 trips in \d+ ms$/),
  ])
}, 30_000)

test('a nightly run that crashes doesn’t take the backend down', async () => {
  await db.sql`
    create function refuse() returns trigger language plpgsql as $$
    begin raise exception 'the disk is full'; end $$`
  await db.sql`create trigger refuse before insert on nightly_runs for each row execute function refuse()`
  onTestFinished(async () => void (await db.sql`drop function refuse cascade`))
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 06:04:56', printed)

  await vi.waitFor(
    () => expect(printed).toContain('backend: the nightly run failed: it exited with code 1'),
    { timeout: 25_000, interval: 100 },
  )

  expect(printed.join('\n')).toContain('the disk is full')
  expect((await fetch(`${backend}/health`)).status).toBe(200)
  expect(await db.sql`select from nightly_runs`).toHaveLength(0)
}, 30_000)

test('a backend that starts after 06:05 starts no nightly run', async () => {
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 06:05:01', printed)

  // It says so when it starts one, which it would have by the time today is rebuilt.
  await vi.waitFor(async () => expect((await fetch(`${backend}/health`)).status).toBe(200), { timeout: 8000 })

  expect(printed.filter((line) => line.includes('the nightly run'))).toEqual([])
  expect(await db.sql`select from nightly_runs`).toHaveLength(0)
}, 15_000)

const noRun = "The nightly run didn't finish this morning. No run has finished yet, so the map shows no estimates."

test('at 09:00 it starts the 09:00 check as its own process, which sends what it finds through ntfy, and keeps answering', async () => {
  const ntfy = await ntfyStandIn()
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 08:59:56', printed, { NTFY_URL: ntfy.url })

  await vi.waitFor(() => expect(printed).toContain('backend: the 09:00 check finished'), {
    timeout: 25_000,
    interval: 100,
  })

  expect(printed).toContain('backend: starting the 09:00 check')
  // 11 March 2026 is in semester, and no nightly run has finished.
  expect(ntfy.messages).toEqual([noRun])
  expect(printed).toContain(`Sent to ntfy: ${noRun}`)
  expect((await fetch(`${backend}/health`)).status).toBe(200)
}, 30_000)

test('a 09:00 check that crashes doesn’t take the backend down', async () => {
  const ntfy = await ntfyStandIn({ status: 500 })
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 08:59:56', printed, { NTFY_URL: ntfy.url })

  await vi.waitFor(
    () => expect(printed).toContain('backend: the 09:00 check failed: it exited with code 1'),
    { timeout: 25_000, interval: 100 },
  )

  expect(printed.join('\n')).toContain('ntfy answered with 500')
  expect((await fetch(`${backend}/health`)).status).toBe(200)
}, 30_000)

test('a backend that starts after 09:00 starts no 09:00 check', async () => {
  const ntfy = await ntfyStandIn()
  const printed: string[] = []
  const backend = await startBackendAt('2026-03-11 09:00:01', printed, { NTFY_URL: ntfy.url })

  await vi.waitFor(async () => expect((await fetch(`${backend}/health`)).status).toBe(200), { timeout: 8000 })

  expect(printed.filter((line) => line.includes('the 09:00 check'))).toEqual([])
  expect(ntfy.messages).toEqual([])
}, 15_000)
