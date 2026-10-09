import postgres from 'postgres'
import { newReport, noteTime } from './report.ts'
import type { LegacyImportReport, Source } from './report.ts'

/** How many rows a legacy database is asked for at once, and how many rows one statement writes. */
const rowsAtOnce = 5000

export interface LegacyImportOptions {
  /** The Postgres the record is written to. */
  databaseUrl: string
  /** The legacy logger's Postgres, which holds `ring_history` and `ring_archive`. */
  legacyUrl: string
  /** The Postgres the 2026-01-18 backup was restored to, which holds its `ring_history`. */
  restoredUrl: string
}

/** A row of a legacy table, as far as the import reads it. */
interface LegacyRow {
  /** The source that gave it. */
  source: Source
  id: number
  /** The poll's time. 214 rows of `ring_archive` have none. */
  timestamp: Date | null
  plate: string | null
  lat: string | null
  lng: string | null
  address: string | null
  color: string | null
  state: string | null
  /** The poll's time minus upstream's `ago`. A row from before the evening of 2026-08-02 has none. */
  fix_ts: Date | null
}

/** The columns every legacy table has, of those the import reads. */
const columns = (source: postgres.Sql) => source`id, timestamp, plate, lat, lng, address, color, state`

/** An observation's row, as the import writes it. `dir` and `sp` stay empty: the legacy logger kept neither. */
interface ObservationRow {
  timestamp: Date
  plate: string
  lat: number
  lng: number
  addr: string | null
  clr: string | null
  ago: number | null
  key: string | null
  legacy_id: number
}

/**
 * A vehicle's rows over this far apart are in two listings, in ms. A parked tracker reports at least every
 * 300 s, so a shorter silence doesn't say that upstream dropped the vehicle.
 */
const splitAfter = 330_000

/**
 * Two rows of one fix have their `fix_ts` this near, in ms. It comes from upstream's `ago`, which moves in
 * 6 s steps.
 */
const sameFixWithin = 6_000

/** A fix, as its first row has it. */
interface Fix {
  lat: number
  lng: number
  /** The `fix_ts` of the first of its rows that has one, in ms. */
  fixAt: number | null
}

/** A listing, rebuilt from the rows that show its vehicle: from the first of them to the last. */
interface Listing {
  /** The id of its row, when an earlier run wrote it. */
  id?: number
  plate: string
  listedAt: Date
  unlistedAt: Date
}

/** A vehicle as its latest row left it. */
interface Vehicle {
  /** The fix it was served with. */
  fix: Fix
  /** The listing that row is in. */
  listing: Listing
}

/**
 * Brings the legacy logs into the record. Run again, it carries on after the last legacy row an observation
 * was written for, and writes what one run over all the rows would have written.
 */
export async function importLegacy({
  databaseUrl,
  legacyUrl,
  restoredUrl,
}: LegacyImportOptions): Promise<LegacyImportReport> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  // Every transaction on a legacy database is read-only, so nothing the import runs can write to one.
  const readOnly = { max: 1, onnotice: () => {}, connection: { default_transaction_read_only: true } }
  const legacy = postgres(legacyUrl, readOnly)
  const restored = postgres(restoredUrl, readOnly)
  try {
    return await sql.begin(async (tx) => {
      // The logger's record begins with the first time it speaks of. Its first poll is nowhere in it: until it
      // has an observation or a blind spot, the last successful poll is the nearest it holds.
      const [{ after, begins }] = await tx<[{ after: number; begins: Date | null }]>`
        select
          coalesce((select max(legacy_id) from observations), 0) as after,
          least(
            (select min(timestamp) from observations where legacy_id is null),
            (select min(started_at) from blind_spots),
            (select polled_at from last_successful_poll)
          ) as begins`
      const report = newReport(after, begins)
      /** The rows of a legacy table that this run is to read. */
      const unread = (source: postgres.Sql) =>
        begins ? source`id > ${after} and (timestamp < ${begins} or timestamp is null)` : source`id > ${after}`
      // One statement reads both tables, so that a row the daily cleaner moves meanwhile is in one of them. Had
      // both a row, `ring_history` would give it first.
      const historyAndArchive = legacy<LegacyRow[]>`
        select 'ring_history' as source, ${columns(legacy)}, fix_ts from ring_history where ${unread(legacy)}
        union all
        select 'ring_archive' as source, ${columns(legacy)}, fix_ts from ring_archive where ${unread(legacy)}
        order by id, source desc`
      // The backup was taken before `fix_ts` existed, and has no such column.
      const backup = restored<LegacyRow[]>`
        select 'backup' as source, ${columns(restored)}, null::timestamptz as fix_ts
        from ring_history where ${unread(restored)} order by id`
      const rows = union(
        rowsRead(historyAndArchive.cursor(rowsAtOnce), report),
        rowsRead(backup.cursor(rowsAtOnce), report),
      )

      let observations: ObservationRow[] = []
      const write = async () => {
        if (observations.length > 0) await tx`insert into observations ${tx(observations)}`
        observations = []
      }
      /** The listings this run opens, in the order they open. */
      const opened: Listing[] = []
      /** The listings of an earlier run that this run's rows carry on. */
      const carriedOn = new Set<Listing>()
      const vehicles = await vehiclesSoFar(tx, begins)
      for await (const row of rows) {
        const counts = report.sources[row.source]
        counts.taken++
        const lat = coordinate(row.lat)
        const lng = coordinate(row.lng)
        // With no time, plate or position it can't be an observation.
        if (!row.timestamp) {
          report.leftOut.noTime++
          continue
        }
        if (!row.plate || lat === null || lng === null) {
          report.leftOut.noPlateOrPosition++
          continue
        }
        const fix = { lat, lng, fixAt: row.fix_ts && row.fix_ts.getTime() }
        let vehicle = vehicles.get(row.plate)
        if (!vehicle || row.timestamp.getTime() - vehicle.listing.unlistedAt.getTime() > splitAfter) {
          const listing = { plate: row.plate, listedAt: row.timestamp, unlistedAt: row.timestamp }
          opened.push(listing)
          counts.listings++
          vehicle = { fix, listing }
          vehicles.set(row.plate, vehicle)
        } else {
          const { listing } = vehicle
          // A row or two aren't in the order of their times.
          if (row.timestamp > listing.unlistedAt) {
            listing.unlistedAt = row.timestamp
            if (listing.id !== undefined) carriedOn.add(listing)
          }
          if (isSameFix(vehicle.fix, fix)) {
            vehicle.fix.fixAt ??= fix.fixAt
            continue
          }
          vehicle.fix = fix
        }
        counts.observations++
        observations.push({
          timestamp: row.timestamp,
          plate: row.plate,
          lat,
          lng,
          addr: row.address,
          clr: row.color,
          // In minutes, as upstream gives it.
          ago: row.fix_ts && (row.timestamp.getTime() - row.fix_ts.getTime()) / 60_000,
          key: row.state,
          legacy_id: row.id,
        })
        if (observations.length === rowsAtOnce) await write()
      }
      await write()
      for (let i = 0; i < opened.length; i += rowsAtOnce) {
        const listings = opened.slice(i, i + rowsAtOnce).map(({ plate, listedAt, unlistedAt }) => ({
          plate,
          listed_at: listedAt,
          unlisted_at: unlistedAt,
        }))
        await tx`insert into listings ${tx(listings)}`
      }
      // At most one for each vehicle.
      for (const { id, unlistedAt } of carriedOn) {
        await tx`update listings set unlisted_at = ${unlistedAt} where id = ${id!}`
      }
      report.carriedOn = carriedOn.size
      return report
    })
  } finally {
    await Promise.all([sql.end(), legacy.end(), restored.end()])
  }
}

/**
 * Each vehicle as the runs so far left it, by plate: the fix of its last observation and its last listing. A
 * row of the next run that carries either on then does so across the two runs. `begins` is where the
 * logger's record begins: a listing from then on is the logger's.
 */
async function vehiclesSoFar(tx: postgres.TransactionSql, begins: Date | null): Promise<Map<string, Vehicle>> {
  const rows = await tx<
    {
      plate: string
      timestamp: Date
      lat: number
      lng: number
      ago: number | null
      id: number
      listed_at: Date
      unlisted_at: Date
    }[]
  >`
    select plate, o.timestamp, o.lat, o.lng, o.ago, l.id, l.listed_at, l.unlisted_at
    from (
      select distinct on (plate) plate, timestamp, lat, lng, ago from observations
      where legacy_id is not null order by plate, legacy_id desc
    ) o
    join (
      select distinct on (plate) plate, id, listed_at, unlisted_at from listings
      ${begins ? tx`where listed_at < ${begins}` : tx``}
      order by plate, listed_at desc
    ) l using (plate)`
  const vehicles = new Map<string, Vehicle>()
  for (const { plate, timestamp, lat, lng, ago, id, listed_at, unlisted_at } of rows) {
    // The `fix_ts` the observation's `ago` was made of, which was in whole ms.
    const fixAt = ago === null ? null : timestamp.getTime() - Math.round(ago * 60_000)
    const listing = { id, plate, listedAt: listed_at, unlistedAt: unlisted_at }
    vehicles.set(plate, { fix: { lat, lng, fixAt }, listing })
  }
  return vehicles
}

/**
 * Whether a row holds the fix its vehicle was served with before, served again: the position is the same and,
 * where both have a `fix_ts`, those are near enough.
 */
function isSameFix(served: Fix, row: Fix): boolean {
  if (row.lat !== served.lat || row.lng !== served.lng) return false
  return served.fixAt === null || row.fixAt === null || Math.abs(row.fixAt - served.fixAt) <= sameFixWithin
}

/** A legacy row's `lat` or `lng`, which is text, as a number. Null where it holds none. */
function coordinate(text: string | null): number | null {
  if (text === null || text.trim() === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/** A legacy database's answer row by row, as it comes some rows at a time. Each row is counted as read. */
async function* rowsRead(
  answer: AsyncIterable<LegacyRow[]>,
  report: LegacyImportReport,
): AsyncGenerator<LegacyRow> {
  for await (const rows of answer) {
    for (const row of rows) {
      const counts = report.sources[row.source]
      counts.read++
      if (row.timestamp) noteTime(counts, row.timestamp)
      yield row
    }
  }
}

/**
 * The union of several answers by the legacy id, in the order of the ids, which is the order each answer is
 * in. A row that comes twice is given once: the one of the answer named first, and in one answer the first.
 */
async function* union(...answers: AsyncGenerator<LegacyRow>[]): AsyncGenerator<LegacyRow> {
  try {
    const next = await Promise.all(answers.map((answer) => answer.next()))
    /** The id of the row given last. */
    let given: number | undefined
    for (;;) {
      /** The answer whose next row has the lowest id. */
      let lowest: number | undefined
      for (const [i, { done, value }] of next.entries()) {
        if (!done && (lowest === undefined || value.id < next[lowest]!.value.id)) lowest = i
      }
      if (lowest === undefined) return
      const row: LegacyRow = next[lowest]!.value
      next[lowest] = await answers[lowest]!.next()
      if (row.id === given) continue
      given = row.id
      yield row
    }
  } finally {
    // Closes what a database was still being asked for, when the import stopped before its last row.
    await Promise.all(answers.map((answer) => answer.return(undefined)))
  }
}
