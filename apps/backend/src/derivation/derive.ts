import type { DateTime } from 'luxon'
import type postgres from 'postgres'
import { dayAfter, ServiceTime } from '../data/load.ts'
import type { Data, ServiceDay } from '../data/load.ts'
import { readServiceDay } from '../record/service-day.ts'
import type { RecordRow } from '../record/service-day.ts'
import { Trips } from '../trips/trips.ts'
import type { TrackedTrip, Trip } from '../trips/trips.ts'
import { noteDay } from './report.ts'
import type { DerivationReport } from './report.ts'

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

/** A row of the trip-fixes table. */
interface TripFixesRow {
  trip_id: number
  times: postgres.ArrayParameter<Date[]>
  progress: postgres.ArrayParameter<number[]>
}

/** Postgres' id for `double precision`: an array of numbers is sent as one of these. */
const float8 = 701

/**
 * Derives one service day's trips from the record, each with its stop passages and its fixes, and replaces the
 * day's trips, stop passages and fixes with them. A day with no timetable gets none. `report` counts what it made.
 */
export async function deriveServiceDay(
  tx: postgres.TransactionSql,
  data: Pick<Data, 'garage' | 'stops'>,
  serviceDay: ServiceDay,
  report: DerivationReport,
): Promise<void> {
  const day = serviceDay.date
  // A trip's stop passages and fixes go with it.
  await tx`delete from trips where service_day = ${day}`
  noteDay(report, serviceDay)
  if (serviceDay.noTimetable) return
  const trips = new Trips(data, serviceDay)
  for (const row of await readServiceDay(tx, day)) take(trips, row)
  const settled = trips.settled(endOf(day))
  const rows = settled.map((trip) => tripRow(day, trip, report))
  if (rows.length > 0) {
    const stored = await tx<StoredTrip[]>`insert into trips ${tx(rows)} returning id, line, departure`
    const tracked = settled.flatMap((trip, i) =>
      trip.status === 'tracked' ? [{ id: idOf(stored, rows[i]), trip }] : [],
    )
    const passages = tracked.flatMap(({ id, trip }) => stopPassageRows(id, trip))
    if (passages.length > 0) await tx`insert into stop_passages ${tx(passages)}`
    const fixes = tracked.flatMap(({ id, trip }) => tripFixesRows(tx, id, trip))
    if (fixes.length > 0) await tx`insert into trip_fixes ${tx(fixes)}`
  }
  report.refused.push(...trips.refused)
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

/** A trip's fixes as their row. A trip with no fix has none. */
function tripFixesRows(tx: postgres.TransactionSql, tripId: number, { fixes }: TrackedTrip): TripFixesRow[] {
  if (fixes.length === 0) return []
  return [
    {
      trip_id: tripId,
      times: tx.array(fixes.map(({ time }) => time.toJSDate())),
      progress: tx.array(
        fixes.map(({ s }) => s),
        float8,
      ),
    },
  ]
}

/** The 06:00 a service day ends at. */
const endOf = (day: string): DateTime => new ServiceTime(0).toLuxon(dayAfter(day))
