import type { Hono } from 'hono'
import { DateTime } from 'luxon'
import { createApp } from './api/app.ts'
import { liveCopy, liveResponse } from './api/live.ts'
import type { LiveCopy } from './api/live.ts'
import type { Data } from './data/load.ts'
import { openRecord } from './record/record.ts'
import { Today } from './today/today.ts'

/** How a read of the record went. A successful one says how many rows it took. */
export type ReadResult = { successful: true; rows: number } | { successful: false; error: unknown }

export interface Backend {
  /** What answers the page. Until the first successful read every answer is "not ready". */
  app: Hono
  /**
   * Reads the record once, and takes what it holds into today. The first successful read rebuilds today from
   * 06:00, and the live response is served from then on.
   */
  read(): Promise<ReadResult>
  /**
   * Makes the live response as today and the clock have it now. One that changed is compressed, and served
   * from then on. It does nothing until today is rebuilt.
   */
  refresh(): void
  /** Calls `readNow` on each of the logger's notifications, from when the promise resolves. */
  listen(readNow: () => void): Promise<void>
  /** Closes its Postgres connections. */
  close(): Promise<void>
}

export interface BackendOptions {
  data: Data
  /** The Postgres the record is read from. */
  databaseUrl: string
  /** The one origin whose pages may read the answers, when it isn't the page's own. */
  pageOrigin?: string
  /** The clock every decision is made by. */
  now?: () => Date
  /** How long a read waits for Postgres, in ms. */
  readWithin?: number
}

/**
 * The backend: today held in memory, made of what it reads from the record and served as the live response.
 */
export function createBackend(options: BackendOptions): Backend {
  const { data, databaseUrl, pageOrigin, now = () => new Date(), readWithin } = options
  const record = openRecord(databaseUrl, { readWithin })
  const time = () => DateTime.fromJSDate(now())
  /** Today, from the first read on. */
  let today: Today | undefined
  /** Whether a read has been successful, so that today is rebuilt. */
  let rebuilt = false
  let served: LiveCopy | undefined
  const app = createApp(data, { pageOrigin, live: () => served, now })

  function refresh() {
    if (!today || !rebuilt) return
    const refreshedAt = time()
    today.advance(refreshedAt)
    const json = JSON.stringify(liveResponse(today, refreshedAt))
    if (json !== served?.json) served = liveCopy(json)
  }

  return {
    app,
    async read() {
      today ??= new Today(data, time())
      let read
      try {
        read = await record.read(today.from)
      } catch (error) {
        // Without the record the last successful poll's time stays as it is, and grows old.
        today.noteRead(time())
        return { successful: false, error }
      }
      // The clock is read once Postgres has answered: 06:00 may have passed since the read was asked for, and
      // a row polled after 06:00 is of the new day.
      today.take(read, time())
      if (!rebuilt) {
        rebuilt = true
        refresh()
      }
      return { successful: true, rows: read.rows }
    },
    refresh,
    listen: (readNow) => record.listen(readNow),
    close: () => record.close(),
  }
}
