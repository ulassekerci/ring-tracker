import { DateTime } from 'luxon'
import postgres from 'postgres'

/**
 * The channel the logger notifies on, after each write the map can show, and the nightly run when it finishes.
 * A notification carries nothing: it means "read now".
 */
export const readNowChannel = 'read_now'

/** One observation: a vehicle's new fix, as a poll showed it first. */
export interface Observation {
  plate: string
  /** That poll's time. */
  polledAt: DateTime
  /** The fix's time: the poll's time minus the row's `ago`, where it has one. */
  time: DateTime
  lat: number
  lng: number
  /** Its speed, as upstream gives it, in whole km/h. None where the row has none. */
  speed?: number
}

export interface Listing {
  /** The id of its row. */
  id: number
  plate: string
  listedAt: DateTime
  /** None while the listing is open. */
  unlistedAt?: DateTime
}

export interface BlindSpot {
  startedAt: DateTime
  endedAt: DateTime
}

/** What one read of the record holds. */
export interface RecordRead {
  /** The observations written since the read before, in the order of their polls' times. */
  observations: Observation[]
  /** The listings opened since the read before, in the order they opened. */
  listings: Listing[]
  /** The listings that a read before this one held as open, and that have closed since. */
  closed: Listing[]
  /** The blind spots written since the read before. */
  blindSpots: BlindSpot[]
  /** The time of the last successful poll. None before the logger's first. */
  lastSuccessfulPoll?: DateTime
  /** The id of the newest finished nightly run: a later run's is higher. None before the first. */
  finishedRun?: number
  /** How many rows it took from the record. */
  rows: number
}

/** The record, as the backend reads it. It never writes to it. */
export interface RecordReader {
  /**
   * One read: every row after the last one read, which of the listings read as open have closed, the time of
   * the last successful poll and the newest finished nightly run. A row
   * from before `from` is skipped: an observation polled before it, and a listing or a blind spot that had
   * ended by it. The first read takes every row from `from` on, and the listings open then. That is a whole
   * day, which comes in time order, also where a row was written later than it happened.
   *
   * A read that Postgres hasn't answered in time fails. The next one waits for the same answer, so no row
   * is read twice or passed over.
   */
  read(from: DateTime): Promise<RecordRead>
  /**
   * Asks the same Postgres for something that isn't the record's, on the connection the record is read on:
   * what the nightly run wrote. `ask` gets one snapshot, which it can only read.
   */
  snapshot<T>(ask: (tx: postgres.TransactionSql) => Promise<T>): Promise<T>
  /** Calls `readNow` on each of the logger's notifications, from when the promise resolves. */
  listen(readNow: () => void): Promise<void>
  /** Closes its Postgres connections. */
  close(): Promise<void>
}

export type ObservationRow = {
  id: number
  timestamp: Date
  plate: string
  lat: number
  lng: number
  ago: number | null
  sp: number | null
}
export type ListingRow = { id: number; plate: string; listed_at: Date; unlisted_at: Date | null }
export type BlindSpotRow = { id: number; started_at: Date; ended_at: Date }

/** What one read brings from Postgres. */
type Rows = [
  ObservationRow[],
  ListingRow[],
  ListingRow[],
  BlindSpotRow[],
  { polled_at: Date }[],
  { id: number | null }[],
]

export interface RecordOptions {
  /** How long a read waits for Postgres, in ms. */
  readWithin?: number
}

export function openRecord(databaseUrl: string, { readWithin = 3_000 }: RecordOptions = {}): RecordReader {
  // Every transaction is read-only, so nothing the backend runs can write to the record. A connection lost
  // is tried again after 1 s: the one that listens tries by itself until Postgres is back.
  const sql = postgres(databaseUrl, {
    max: 1,
    backoff: () => 1,
    onnotice: () => {},
    connection: { default_transaction_read_only: true },
  })
  /** The id of the last row read from each table. */
  const last = { observation: 0, listing: 0, blindSpot: 0 }
  /** The ids of the listings read as open. */
  const open = new Set<number>()

  function ask(from: DateTime): Promise<Rows> {
    const since = from.toJSDate()
    // One snapshot of the record, so a listing and the observation written with it are read together.
    return sql.begin('isolation level repeatable read read only', (tx) => [
      tx<ObservationRow[]>`
        select id, timestamp, plate, lat, lng, ago, sp from observations
        where id > ${last.observation} and timestamp >= ${since} order by timestamp, id`,
      tx<ListingRow[]>`
        select id, plate, listed_at, unlisted_at from listings
        where id > ${last.listing} and (unlisted_at is null or unlisted_at >= ${since}) order by id`,
      tx<ListingRow[]>`
        select id, plate, listed_at, unlisted_at from listings
        where id = any(${[...open]}::integer[]) and unlisted_at is not null order by id`,
      tx<BlindSpotRow[]>`
        select id, started_at, ended_at from blind_spots
        where id > ${last.blindSpot} and ended_at >= ${since} order by id`,
      tx<{ polled_at: Date }[]>`select polled_at from last_successful_poll`,
      tx<{ id: number | null }[]>`select max(id) as id from nightly_runs`,
    ]) as Promise<Rows>
  }

  const asked = askWithin(ask, readWithin)

  async function read(from: DateTime): Promise<RecordRead> {
    const [observations, listings, closed, blindSpots, polls, runs] = await asked(from)

    // Only a read that came back moves on: one that failed is made again by the next.
    last.observation = lastId(observations, last.observation)
    last.listing = lastId(listings, last.listing)
    last.blindSpot = lastId(blindSpots, last.blindSpot)
    for (const row of listings) if (!row.unlisted_at) open.add(row.id)
    for (const row of closed) open.delete(row.id)

    return {
      observations: observations.map(observation),
      listings: listings.map(listing),
      closed: closed.map(listing),
      blindSpots: blindSpots.map(blindSpot),
      lastSuccessfulPoll: polls[0] && DateTime.fromJSDate(polls[0].polled_at),
      finishedRun: runs[0].id ?? undefined,
      rows: observations.length + listings.length + closed.length + blindSpots.length,
    }
  }

  return {
    read,
    snapshot: <T>(ask: (tx: postgres.TransactionSql) => Promise<T>) =>
      sql.begin('isolation level repeatable read read only', ask) as Promise<T>,
    async listen(readNow) {
      await sql.listen(readNowChannel, readNow)
    },
    close: () => sql.end({ timeout: 5 }),
  }
}

/** The highest id among `rows`, which is `last` where there are none. */
function lastId(rows: { id: number }[], last: number): number {
  return rows.reduce((id, row) => Math.max(id, row.id), last)
}

export function observation(row: ObservationRow): Observation {
  const polledAt = DateTime.fromJSDate(row.timestamp)
  // `ago` is in minutes.
  return {
    plate: row.plate,
    polledAt,
    time: polledAt.minus({ minutes: row.ago ?? 0 }),
    lat: row.lat,
    lng: row.lng,
    ...(row.sp !== null && { speed: row.sp }),
  }
}

export function listing(row: ListingRow): Listing {
  return {
    id: row.id,
    plate: row.plate,
    listedAt: DateTime.fromJSDate(row.listed_at),
    ...(row.unlisted_at && { unlistedAt: DateTime.fromJSDate(row.unlisted_at) }),
  }
}

export function blindSpot(row: BlindSpotRow): BlindSpot {
  return { startedAt: DateTime.fromJSDate(row.started_at), endedAt: DateTime.fromJSDate(row.ended_at) }
}

/** Something asked of Postgres that it didn't answer in time. */
class NoAnswer extends Error {}

/**
 * `ask`, with `ms` for Postgres to answer it in. An ask it hasn't answered by then fails and stays asked, and
 * the next one waits for the same answer: while Postgres is starting, postgres.js keeps a query waiting
 * without a word.
 */
export function askWithin<Args extends unknown[], Answer>(
  ask: (...args: Args) => Promise<Answer>,
  ms: number,
): (...args: Args) => Promise<Answer> {
  /** The ask Postgres hasn't answered yet. */
  let waiting: Promise<Answer> | undefined
  return async (...args) => {
    const asked = (waiting ??= ask(...args))
    try {
      const answer = await within(asked, ms)
      waiting = undefined
      return answer
    } catch (error) {
      if (!(error instanceof NoAnswer)) waiting = undefined
      throw error
    }
  }
}

/** What `asked` resolves to, when it does within `ms`. */
async function within<T>(asked: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer(`Postgres gave no answer in ${ms} ms`)), ms)
  })
  try {
    return await Promise.race([asked, late])
  } finally {
    clearTimeout(timer)
  }
}
