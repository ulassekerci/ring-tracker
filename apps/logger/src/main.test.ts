import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'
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

/** A made-up upstream over HTTP. It answers each poll with one vehicle, until it is told to answer no more. */
async function startUpstream() {
  const askedAt: number[] = []
  let answering = true
  const server = createServer((_, response) => {
    askedAt.push(performance.now())
    if (!answering) return
    // Node 26's fetch waits 2 s before it asks again over a connection this server kept open.
    response.setHeader('connection', 'close')
    response.end(JSON.stringify([{ id: '06 DF 8064', lat: '39.907168', lng: '32.784343', ago: 0.2, stops: [] }]))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/ring.json`,
    /** When each poll came, in ms. */
    askedAt,
    /** From now on a poll is left waiting for its answer. */
    stopAnswering() {
      answering = false
    },
  }
}

/** Starts the logger as a process, polling this upstream into the test database. */
function startLogger(upstreamUrl: string) {
  const logger = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: db.url, UPSTREAM_URL: upstreamUrl },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  onTestFinished(() => void logger.kill('SIGKILL'))
  return logger
}

/** The time of the last successful poll as Postgres holds it, in ms. 0 before there is one. */
async function lastSuccessfulPollMs(): Promise<number> {
  const [last] = await db.sql<{ polled_at: Date }[]>`select polled_at from last_successful_poll`
  return last ? last.polled_at.getTime() : 0
}

test('started as a process, it polls upstream once a second, writes what a poll shows, and exits at once on the stop signal', async () => {
  const upstream = await startUpstream()
  const logger = startLogger(upstream.url)

  await vi.waitFor(() => expect(upstream.askedAt.length).toBeGreaterThanOrEqual(3), { timeout: 8000 })
  const [first, second, third] = upstream.askedAt
  expect(second! - first!).toBeGreaterThan(800)
  expect(second! - first!).toBeLessThan(1500)
  expect(third! - second!).toBeGreaterThan(800)
  expect(third! - second!).toBeLessThan(1500)
  expect(await db.sql`select plate, lat, lng, ago from observations`).toEqual([
    { plate: '06 DF 8064', lat: 39.907168, lng: 32.784343, ago: 0.2 },
  ])
  expect(await db.sql`select plate, unlisted_at from listings`).toEqual([{ plate: '06 DF 8064', unlisted_at: null }])

  // The signal comes while a poll waits for upstream's answer.
  upstream.stopAnswering()
  const polls = upstream.askedAt.length
  await vi.waitFor(() => expect(upstream.askedAt.length).toBeGreaterThan(polls), { timeout: 3000 })
  const signalled = performance.now()
  logger.kill('SIGTERM')
  const [code] = await once(logger, 'exit')

  expect(code).toBe(0)
  expect(performance.now() - signalled).toBeLessThan(500)
}, 15_000)

test('killed and started again within 10 s, it carries on from what Postgres holds, and no row says it stopped', async () => {
  const upstream = await startUpstream()
  const killed = startLogger(upstream.url)
  await vi.waitFor(async () => expect(await lastSuccessfulPollMs()).toBeGreaterThan(0), { timeout: 8000 })
  killed.kill('SIGKILL')
  await once(killed, 'exit')
  const lastBefore = await lastSuccessfulPollMs()

  startLogger(upstream.url)
  await vi.waitFor(async () => expect(await lastSuccessfulPollMs()).toBeGreaterThan(lastBefore), { timeout: 8000 })

  expect(await db.sql`select * from blind_spots`).toEqual([])
  // The vehicle is served unchanged, so its listing stays the one open and it has no new fix.
  expect(await db.sql`select plate, unlisted_at from listings`).toEqual([{ plate: '06 DF 8064', unlisted_at: null }])
  expect(await db.sql`select plate, ago from observations`).toEqual([{ plate: '06 DF 8064', ago: 0.2 }])
}, 20_000)
