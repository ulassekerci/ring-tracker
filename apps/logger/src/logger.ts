import postgres from 'postgres'
import { readVehicles } from './upstream.ts'
import type { AskUpstream, Vehicle } from './upstream.ts'

/** A listing closes after this many successful polls without its plate. */
const pollsToUnlist = 10

/** A blind spot starts after this long without a successful poll, in ms. */
const blindSpotAfter = 10_000

/** What stopped a poll: upstream, or Postgres, which every poll writes to. */
type StoppedBy = 'upstream' | 'postgres'

/** How a poll went. One that wasn't successful says what stopped it. */
export type PollResult = { successful: true } | { successful: false; stoppedBy: StoppedBy; error: unknown }

export interface Logger {
  /**
   * Polls upstream once, and writes what the poll shows. The first poll carries on from the open listings
   * and the last successful poll's time that Postgres holds.
   */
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
  /** The time of the last successful poll: this logger's, or until it has one, the one Postgres holds. */
  let lastSuccessful: Date | null = null
  /**
   * Why there was no successful poll since then, for the blind spot the stretch may become: what stopped
   * the first poll in it, or `logger` when the blind spot had already started when this logger did.
   */
  let why: 'logger' | StoppedBy | null = null
  /** When this logger made its first poll. */
  let startedAt: Date | null = null
  /** Whether the open listings and the last successful poll's time were read from Postgres. */
  let carriedOn = false

  /**
   * Reads the open listings and the last successful poll's time from Postgres, where the logger before
   * this one left them. A listing is held as if that poll showed its vehicle as its newest observation
   * has it. So a vehicle served unchanged since, with a higher `ago`, has no new fix.
   */
  async function carryOn(firstPoll: Date) {
    const [last] = await sql<{ polled_at: Date }[]>`select polled_at from last_successful_poll`
    // No logger has polled into this record yet.
    if (!last) return
    // Every open listing has an observation: the write that opened it wrote one.
    const rows = await sql<({ id: number } & Vehicle)[]>`
      select listings.id, shown.plate, lat, lng, addr, dir, sp, clr, ago, key
      from listings
      cross join lateral (
        select * from observations
        where plate = listings.plate and timestamp >= listed_at and legacy_id is null
        order by id desc limit 1
      ) shown
      where unlisted_at is null`
    for (const { id, ...shown } of rows) {
      listings.set(shown.plate, { id, shown, shownAt: last.polled_at, pollsWithout: 0 })
    }
    lastSuccessful = last.polled_at
    if (longEnoughForBlindSpot(last.polled_at, firstPoll)) why = 'logger'
  }

  /** A poll that wasn't successful. The first one since the last successful poll says why. */
  function stopped(stoppedBy: StoppedBy, error: unknown): PollResult {
    why ??= stoppedBy
    return { successful: false, stoppedBy, error }
  }

  async function poll(): Promise<PollResult> {
    startedAt ??= now()
    let vehicles: Vehicle[]
    try {
      vehicles = readVehicles(await askUpstream())
    } catch (error) {
      return stopped('upstream', error)
    }
    const time = now()

    if (!carriedOn) {
      try {
        await carryOn(startedAt)
      } catch (error) {
        return stopped('postgres', error)
      }
      carriedOn = true
    }

    // The blind spot this poll ends. With no poll stopped in it, the logger made none.
    const blindSpot =
      lastSuccessful && longEnoughForBlindSpot(lastSuccessful, time)
        ? { started_at: lastSuccessful, ended_at: time, why: why ?? 'logger' }
        : null
    // A blind spot closes every listing, so each vehicle this poll shows is in a new one.
    const stillOpen = blindSpot ? new Map<string, Listing>() : listings

    const opened = vehicles.filter((vehicle) => !stillOpen.has(vehicle.plate))
    const fixes = vehicles.filter((vehicle) => {
      const listing = stillOpen.get(vehicle.plate)
      return !listing || isNewFix(listing.shown, vehicle)
    })
    const plates = new Set(vehicles.map((vehicle) => vehicle.plate))
    const closed = [...stillOpen.values()].filter(
      (listing) => !plates.has(listing.shown.plate) && listing.pollsWithout + 1 === pollsToUnlist,
    )

    // The ids of the rows of the listings this poll opened, by plate.
    const ids = new Map<string, number>()
    try {
      await sql.begin(async (tx) => {
        if (blindSpot) {
          await tx`insert into blind_spots ${tx(blindSpot)}`
          // The listings that were open are completed at the last successful poll before it.
          await tx`
            update listings set unlisted_at = ${blindSpot.started_at}
            where id in ${tx([...listings.values()].map((listing) => listing.id))}`
        }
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
        await tx`
          insert into last_successful_poll (polled_at) values (${time})
          on conflict (only_row) do update set polled_at = excluded.polled_at`
        // Only a write the map can show is told: the last successful poll's time alone isn't one.
        if (blindSpot || opened.length > 0 || fixes.length > 0 || closed.length > 0) await tx`notify read_now`
      })
    } catch (error) {
      // The poll is lost: nothing of it is kept to write later.
      return stopped('postgres', error)
    }

    if (blindSpot) listings.clear()
    for (const listing of closed) listings.delete(listing.shown.plate)
    for (const listing of listings.values()) listing.pollsWithout++
    for (const vehicle of vehicles) {
      const id = listings.get(vehicle.plate)?.id ?? ids.get(vehicle.plate)!
      listings.set(vehicle.plate, { id, shown: vehicle, shownAt: time, pollsWithout: 0 })
    }
    lastSuccessful = time
    why = null
    return { successful: true }
  }

  return {
    poll,
    // Nothing is waited for: postgres.js never finishes a plain `end()` when the last write lost its connection.
    close: () => sql.end({ timeout: 0 }),
  }
}

/** Whether the stretch between two times, with no successful poll in it, is a blind spot. */
function longEnoughForBlindSpot(from: Date, to: Date): boolean {
  return to.getTime() - from.getTime() >= blindSpotAfter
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
