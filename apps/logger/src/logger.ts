import postgres from 'postgres'
import { readVehicles } from './upstream.ts'
import type { AskUpstream, Vehicle } from './upstream.ts'

/** A listing closes after this many successful polls without its plate. */
const pollsToUnlist = 10

/** How a poll went. One that wasn't successful says what stopped it: upstream, or the write to Postgres. */
export type PollResult = { successful: true } | { successful: false; stoppedBy: 'upstream' | 'postgres'; error: unknown }

export interface Logger {
  /** Polls upstream once, and writes what the poll shows. */
  poll(): Promise<PollResult>
  /** Closes its Postgres connection. */
  close(): Promise<void>
}

export interface LoggerOptions {
  /** The Postgres the record is written to. */
  databaseUrl: string
  askUpstream: AskUpstream
  /** The clock a poll's time is read from. */
  now?: () => Date
}

/** An open listing, as the logger holds it between polls. */
interface Listing {
  /** The id of its row. */
  id: number
  /** The vehicle as the last poll showing it did. */
  shown: Vehicle
  /** That poll's time. */
  shownAt: Date
  /** How many successful polls since then were without it. */
  pollsWithout: number
}

export function createLogger({ databaseUrl, askUpstream, now = () => new Date() }: LoggerOptions): Logger {
  // One connection, as one poll is written at a time. With postgres.js's backoff, a write after a long
  // stop of Postgres would wait up to 20 s before it tried to connect again.
  const sql = postgres(databaseUrl, { max: 1, backoff: false, onnotice: () => {} })
  /** The open listings, by plate. */
  const listings = new Map<string, Listing>()

  return {
    async poll() {
      let vehicles: Vehicle[]
      try {
        vehicles = readVehicles(await askUpstream())
      } catch (error) {
        return { successful: false, stoppedBy: 'upstream', error }
      }
      const time = now()

      const opened = vehicles.filter((vehicle) => !listings.has(vehicle.plate))
      const fixes = vehicles.filter((vehicle) => {
        const listing = listings.get(vehicle.plate)
        return !listing || isNewFix(listing.shown, vehicle)
      })
      const plates = new Set(vehicles.map((vehicle) => vehicle.plate))
      const closed = [...listings.values()].filter(
        (listing) => !plates.has(listing.shown.plate) && listing.pollsWithout + 1 === pollsToUnlist,
      )

      // The ids of the rows of the listings this poll opened, by plate.
      const ids = new Map<string, number>()
      if (opened.length > 0 || fixes.length > 0 || closed.length > 0) {
        try {
          await sql.begin(async (tx) => {
            if (fixes.length > 0) {
              await tx`insert into observations ${tx(fixes.map((vehicle) => ({ timestamp: time, ...vehicle })))}`
            }
            for (const listing of closed) {
              await tx`update listings set unlisted_at = ${listing.shownAt} where id = ${listing.id}`
            }
            if (opened.length > 0) {
              const rows = await tx<{ id: number; plate: string }[]>`
                insert into listings ${tx(opened.map(({ plate }) => ({ plate, listed_at: time })))}
                returning id, plate`
              for (const row of rows) ids.set(row.plate, row.id)
            }
            await tx`notify read_now`
          })
        } catch (error) {
          // The poll is lost: nothing of it is kept to write later.
          return { successful: false, stoppedBy: 'postgres', error }
        }
      }

      for (const listing of closed) listings.delete(listing.shown.plate)
      for (const listing of listings.values()) listing.pollsWithout++
      for (const vehicle of vehicles) {
        const id = listings.get(vehicle.plate)?.id ?? ids.get(vehicle.plate)!
        listings.set(vehicle.plate, { id, shown: vehicle, shownAt: time, pollsWithout: 0 })
      }
      return { successful: true }
    },
    close: () => sql.end(),
  }
}

const fieldsBesidesAgo = ['lat', 'lng', 'addr', 'dir', 'sp', 'clr', 'key'] as const

/**
 * Whether a vehicle has a new fix since its previous poll: its `ago` dropped, or another field changed.
 * A vehicle shown with no `ago` counts as shown with 0, as its fix is then timed by the poll alone.
 */
function isNewFix(previous: Vehicle, vehicle: Vehicle): boolean {
  if ((vehicle.ago ?? 0) < (previous.ago ?? 0)) return true
  return fieldsBesidesAgo.some((field) => vehicle[field] !== previous[field])
}
