import type postgres from 'postgres'
import { ServiceTime } from '../data/load.ts'
import { blindSpot, listing, observation } from './record.ts'
import type { BlindSpot, BlindSpotRow, Listing, ListingRow, Observation, ObservationRow } from './record.ts'

/** One thing the record says: a listing opening or closing, a vehicle's new fix, or a blind spot. */
export type RecordRow =
  | { kind: 'blindSpot'; blindSpot: BlindSpot }
  | { kind: 'listed'; listing: Listing }
  | { kind: 'observed'; observation: Observation }
  | { kind: 'unlisted'; listing: Listing }

/** The order of the rows of one time: a listing opens before its vehicle's fix, and closes after it. */
const order = ['blindSpot', 'listed', 'observed', 'unlisted'] as const

/**
 * What the record says of one service day, in time order: the observations its polls made, the listings
 * that were open in it, and the blind spots that reach into it.
 *
 * - An observation comes at its poll's time, which is the order the logger wrote them in.
 * - A listing that was open at the day's 06:00 opens first, without its fixes from before. One still open at
 *   the next 06:00 doesn't close.
 * - A blind spot comes at its end, when the logger writes it, after the listings it closed and before the
 *   ones that open then.
 * - A blind spot that is still open has no row yet. It runs from the last successful poll, where that is
 *   before the day's end, and comes last, as one that ends with the day.
 */
export async function readServiceDay(sql: postgres.TransactionSql, day: string): Promise<RecordRow[]> {
  const from = new ServiceTime(0).toLuxon(day)
  const [since, until] = [from.toJSDate(), from.plus({ days: 1 }).toJSDate()]
  const observations = await sql<ObservationRow[]>`
    select id, timestamp, plate, lat, lng, ago from observations
    where timestamp >= ${since} and timestamp < ${until}`
  const listings = await sql<ListingRow[]>`
    select id, plate, listed_at, unlisted_at from listings
    where listed_at < ${until} and (unlisted_at is null or unlisted_at >= ${since})`
  const blindSpots = await sql<BlindSpotRow[]>`
    select id, started_at, ended_at from blind_spots where started_at < ${until} and ended_at > ${since}`
  const [stillOpen] = await sql<BlindSpotRow[]>`
    select 0 as id, polled_at as started_at, ${until}::timestamptz as ended_at from last_successful_poll
    where polled_at < ${until}`
  if (stillOpen) blindSpots.push(stillOpen)

  const rows: { at: Date; id: number; row: RecordRow }[] = []
  for (const row of observations) {
    rows.push({ at: row.timestamp, id: row.id, row: { kind: 'observed', observation: observation(row) } })
  }
  for (const row of listings) {
    rows.push({ at: row.listed_at, id: row.id, row: { kind: 'listed', listing: listing(row) } })
    if (row.unlisted_at && row.unlisted_at < until) {
      rows.push({ at: row.unlisted_at, id: row.id, row: { kind: 'unlisted', listing: listing(row) } })
    }
  }
  for (const row of blindSpots) {
    rows.push({ at: row.ended_at, id: row.id, row: { kind: 'blindSpot', blindSpot: blindSpot(row) } })
  }
  return rows
    .sort(
      (a, b) =>
        a.at.getTime() - b.at.getTime() ||
        order.indexOf(a.row.kind) - order.indexOf(b.row.kind) ||
        a.id - b.id,
    )
    .map(({ row }) => row)
}
