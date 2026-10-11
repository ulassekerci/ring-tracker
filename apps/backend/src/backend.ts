import type { Hono } from 'hono'
import { DateTime } from 'luxon'
import { createApp } from './api/app.ts'
import { liveCopy, liveResponse } from './api/live.ts'
import type { LiveCopy } from './api/live.ts'
import { serviceDayOf } from './data/load.ts'
import type { Data } from './data/load.ts'
import { readPredictor } from './predictor/predictor.ts'
import type { Predictor } from './predictor/predictor.ts'
import { askWithin, openRecord } from './record/record.ts'
import { Today } from './today/today.ts'

/**
 * How a read of the record went. A successful one says how many rows it took. One that loaded history and
 * the replay's results says what it loaded, and one that couldn't load what a newer nightly run left says why.
 */
export type ReadResult =
  | { successful: true; rows: number; loaded?: Loaded; loadError?: unknown }
  | { successful: false; error: unknown }

/** What a load of history and the replay's results brought. */
export interface Loaded {
  /** The id of the nightly run they are from. None with no finished run: no line shows estimates then. */
  run?: number
  /** How many past tracked trips the history holds. */
  trips: number
  /** How long the load took, in ms. */
  took: number
}

export interface Backend {
  /** What answers the page. Until the first successful read every answer is "not ready". */
  app: Hono
  /**
   * Reads the record once, and takes what it holds into today. The first successful read rebuilds today from
   * 06:00, and the live response is served from then on.
   *
   * History and the replay's results are loaded before the first read of the record, from the last finished
   * nightly run, and again by a read that finds a newer one. That takes the read of the record as long as
   * the load does.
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

/** How long a load of history and the replay's results waits for Postgres, in ms. */
const loadWithin = 30_000

/**
 * The backend: today held in memory, made of what it reads from the record and served as the live response.
 */
export function createBackend(options: BackendOptions): Backend {
  const { data, databaseUrl, pageOrigin, now = () => new Date(), readWithin } = options
  const record = openRecord(databaseUrl, { readWithin })
  const time = () => DateTime.fromJSDate(now())
  /** Today, from when history and the replay's results are first loaded. */
  let today: Today | undefined
  /** Whether a read has been successful, so that today is rebuilt. */
  let rebuilt = false
  let served: LiveCopy | undefined
  const app = createApp(data, { pageOrigin, live: () => served, now })

  const askForPredictor = askWithin(
    () => record.snapshot((tx) => readPredictor(tx, data, serviceDayOf(time()))),
    loadWithin,
  )

  /**
   * Loads history and the replay's results as the last finished nightly run left them. A load that Postgres
   * hasn't answered in time fails, and the next one waits for the same answer.
   */
  async function load(): Promise<{ predictor: Predictor; loaded: Loaded }> {
    const startedAt = performance.now()
    const predictor = await askForPredictor()
    const { run, trips } = predictor
    return { predictor, loaded: { run, trips, took: Math.round(performance.now() - startedAt) } }
  }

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
      const result: { loaded?: Loaded; loadError?: unknown } = {}
      // History and the replay's results come before today.
      if (!today) {
        try {
          const { predictor, loaded } = await load()
          today = new Today(data, time(), predictor)
          result.loaded = loaded
        } catch (error) {
          return { successful: false, error }
        }
      }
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
      // A nightly run has finished since the one the predictor is from: history and the replay's results are
      // loaded again, and today keeps what the record says of it.
      if ((read.finishedRun ?? 0) > (today.predictor.run ?? 0)) {
        try {
          const { predictor, loaded } = await load()
          today.learn(predictor)
          result.loaded = loaded
        } catch (error) {
          // It keeps what it has, and the next read loads again.
          result.loadError = error
        }
      }
      if (!rebuilt) {
        rebuilt = true
        refresh()
      }
      return { successful: true, rows: read.rows, ...result }
    },
    refresh,
    listen: (readNow) => record.listen(readNow),
    close: () => record.close(),
  }
}
