import { DateTime } from 'luxon'
import postgres from 'postgres'
import { dayAfter, serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import { readServiceDay } from '../record/service-day.ts'
import type { RecordRow } from '../record/service-day.ts'
import { Trips } from '../trips/trips.ts'
import type { TrackedTrip, Trip } from '../trips/trips.ts'
import { newReport, noteDay } from './report.ts'
import type { DerivationReport } from './report.ts'

export interface DeriveOptions {
  data: Pick<Data, 'garage' | 'lines' | 'serviceDay' | 'stops'>
  /** The Postgres that holds the record, and the trips. */
  databaseUrl: string
  /** The first service day to derive, YYYY-MM-DD. */
  from: string
  /** The last one. */
  to: string
  /** The time it is. */
  now?: DateTime
}

/** A row of the trips table. */
interface TripRow {
  service_day: string
  line: string
  departure: Date
  status: 'tracked' | 'ghost_bus' | 'blind'
  plate: string | null
  started_at: Date | null
  finished_at: Date | null
  ended: 'arrived' | 'lost' | null
}

/** What the trips table gives back of a row it has taken. */
type StoredTrip = Pick<TripRow, 'line' | 'departure'> & { id: number }

/** A row of the stop-passages table. */
interface StopPassageRow {
  trip_id: number
  position: number
  stop: string
  reached_at: Date | null
  departed_at: Date | null
}

/**
 * Derives the trips of every service day from `from` to `to` from the record, each with its stop passages,
 * and replaces those days' trips and stop passages with them, in one transaction. A day with no timetable
 * gets none. It reads the record and never writes to it.
 *
 * A day that hasn't ended can't be derived: its record isn't whole yet.
 */
export async function deriveTrips({
  data,
  databaseUrl,
  from,
  to,
  now = DateTime.now(),
}: DeriveOptions): Promise<DerivationReport> {
  // Asking for a day's end refuses a day that isn't written as one.
  if (endOf(from) > endOf(to)) throw new Error(`the first service day, ${from}, is after the last, ${to}`)
  if (to >= serviceDayOf(now)) throw new Error(`${to} hasn't ended`)
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
  try {
    // One snapshot of the record, so a listing and the observation written with it are read together.
    return await sql.begin('isolation level repeatable read', async (tx) => {
      const report = newReport(from, to, data.lines)
      // A trip's stop passages go with it.
      await tx`delete from trips where service_day between ${from} and ${to}`
      for (let day = from; day <= to; day = dayAfter(day)) {
        const serviceDay = data.serviceDay(day)
        noteDay(report, serviceDay)
        if (serviceDay.noTimetable) continue
        const trips = new Trips(data, serviceDay)
        for (const row of await readServiceDay(tx, day)) take(trips, row)
        const settled = trips.settled(endOf(day))
        const rows = settled.map((trip) => tripRow(day, trip, report))
        if (rows.length > 0) {
          const stored = await tx<StoredTrip[]>`insert into trips ${tx(rows)} returning id, line, departure`
          const passages = settled.flatMap((trip, i) =>
            trip.status === 'tracked' ? stopPassageRows(idOf(stored, rows[i]), trip) : [],
          )
          if (passages.length > 0) await tx`insert into stop_passages ${tx(passages)}`
        }
        report.refused.push(...trips.refused)
      }
      return report
    })
  } finally {
    await sql.end()
  }
}

/** Gives the trip rules the record's next row. */
function take(trips: Trips, row: RecordRow): void {
  if (row.kind === 'blindSpot') trips.blindSpot(row.blindSpot)
  else if (row.kind === 'listed') trips.listed(row.listing)
  else if (row.kind === 'observed') trips.observed(row.observation)
  else trips.unlisted(row.listing)
}

/** A trip as its row, counted in the report. */
function tripRow(day: string, trip: Trip, report: DerivationReport): TripRow {
  const { line, time } = trip.departure
  const counts = report.lines.find(({ id }) => id === line.id)!
  const departure = { service_day: day, line: line.id, departure: time.toLuxon(day).toJSDate() }
  if (trip.status !== 'tracked') {
    counts[trip.status]++
    const status = trip.status === 'blind' ? 'blind' : 'ghost_bus'
    return { ...departure, status, plate: null, started_at: null, finished_at: null, ended: null }
  }
  // A trip the day ends on never arrived.
  const ended = trip.ended ?? 'lost'
  counts[ended]++
  return {
    ...departure,
    status: 'tracked',
    plate: trip.plate,
    started_at: trip.startedAt.toJSDate(),
    finished_at: trip.finishedAt?.toJSDate() ?? null,
    ended,
  }
}

/** The id the trips table gave a row: a day has one row for a line and departure time. */
function idOf(stored: StoredTrip[], row: TripRow): number {
  const time = row.departure.getTime()
  return stored.find(({ line, departure }) => line === row.line && departure.getTime() === time)!.id
}

/** A trip's stop passages as their rows, each with the stop at its position in its line's stop order. */
function stopPassageRows(tripId: number, { departure, passages }: TrackedTrip): StopPassageRow[] {
  return passages.map(({ position, reachedAt, departedAt }) => ({
    trip_id: tripId,
    position,
    stop: departure.line.stops[position],
    reached_at: reachedAt?.toJSDate() ?? null,
    departed_at: departedAt?.toJSDate() ?? null,
  }))
}

/** The 06:00 a service day ends at. */
const endOf = (day: string): DateTime => new ServiceTime(0).toLuxon(dayAfter(day))
