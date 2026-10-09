import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
import type { LiveResponse } from '@ring/types'
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

let db: TestDatabase

beforeAll(async () => {
  db = await createTestDatabase()
})

afterAll(async () => {
  await db.drop()
})

beforeEach(async () => {
  await db.sql`truncate observations, listings, blind_spots, last_successful_poll restart identity`
})

/** Starts the backend as a process reading the test database, and gives where it answers. */
async function startBackend(): Promise<string> {
  const backend = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(import.meta.dirname, '..'),
    // Any free port.
    env: { ...process.env, DATABASE_URL: db.url, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  onTestFinished(() => void backend.kill('SIGKILL'))
  for await (const line of createInterface(backend.stdout)) {
    const port = /listening on port (\d+)/.exec(line)?.[1]
    if (port) return `http://127.0.0.1:${port}`
  }
  throw new Error('the backend stopped before it listened')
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
      expect(live.vehicles.map((vehicle) => vehicle.lat)).toEqual([lat])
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
