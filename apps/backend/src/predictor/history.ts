import type postgres from 'postgres'
import { daysBefore, ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import { priorDays } from './pace.ts'
import { fewest, lastDays, lineInStatus } from './profile.ts'
import type { PastFix, PastPassage, PastTrip } from './profile.ts'

/** A past tracked trip as the tables hold it. */
export interface StoredTrip extends PastTrip {
  /** Its row's id. */
  id: number
}

/** What the tables hold of one tracked trip: its row, and its stop passages in the order of their positions. */
interface HistoryRow {
  id: number
  day: string
  line: string
  plate: string
  departure: Date
  /** How long it took from its start to its arrival, in seconds. Null of a trip that never arrived. */
  took: number | null
  /** Each with its times as seconds after the departure time. */
  passages: [position: number, reached: number | null, departed: number | null][]
}

/**
 * Reads what the predictor learns from: every tracked trip the derivation has made that has a stop passage, in
 * the order of their service days. A service day's semester status is what the files say of it now.
 */
export function readHistory(sql: postgres.TransactionSql, data: Pick<Data, 'serviceDay'>): Promise<StoredTrip[]> {
  return readTrips(sql, data, sql``)
}

/**
 * Reads the history the backend holds in memory on service day `today`: the tracked trips of the last 189
 * days, which are the 182 a profile learns from and the 7 more that a pace's prior goes back. A line and
 * semester status with under 8 trips in 182 days gets all its history, as its profiles are then of all of it.
 *
 * The profiles made of it are those the replay makes of every trip, for a departure of `today` and of each
 * of the 7 days before it.
 */
export async function readRecentHistory(
  sql: postgres.TransactionSql,
  data: Pick<Data, 'serviceDay'>,
  today: string,
): Promise<StoredTrip[]> {
  const from = daysBefore(today, lastDays + priorDays)
  // The days that the 182 days of every one of those profiles cover: with 8 trips on them, each has its 8.
  const covered = { from: daysBefore(today, lastDays), before: daysBefore(today, priorDays) }
  const days = await sql<{ line: string; day: string; trips: number }[]>`
    select trips.line, trips.service_day::text as day, count(*)::int as trips
    from trips
    where trips.status = 'tracked' and exists (select from stop_passages where trip_id = trips.id)
    group by trips.line, trips.service_day`
  /** The line and semester status a day's trips are of. */
  const statusOf = ({ line, day }: { line: string; day: string }) => lineInStatus(line, data.serviceDay(day).inSemester)
  /** How many trips each line and semester status has on the covered days. */
  const lately = new Map<string, number>()
  for (const row of days) {
    if (row.day < covered.from || row.day >= covered.before) continue
    lately.set(statusOf(row), (lately.get(statusOf(row)) ?? 0) + row.trips)
  }
  const older = days.filter((row) => row.day < from && (lately.get(statusOf(row)) ?? 0) < fewest)
  const lines = older.map(({ line }) => line)
  const olderDays = older.map(({ day }) => day)
  return readTrips(
    sql,
    data,
    sql`and (trips.service_day >= ${from} or (trips.line, trips.service_day) in (
      select * from unnest(${lines}::text[], ${olderDays}::date[])))`,
  )
}

/** Reads the tracked trips that have a stop passage, in the order of their service days: those `only` keeps. */
async function readTrips(
  sql: postgres.TransactionSql,
  data: Pick<Data, 'serviceDay'>,
  only: postgres.PendingQuery<postgres.Row[]>,
): Promise<StoredTrip[]> {
  // The passages come as JSON: a number array's null would come back as not a number.
  const rows = await sql<HistoryRow[]>`
    select trips.id, trips.service_day::text as day, trips.line, trips.plate, trips.departure,
      extract(epoch from trips.finished_at - trips.started_at)::float8 as took,
      json_agg(
        json_build_array(
          passage.position,
          extract(epoch from passage.reached_at - trips.departure)::float8,
          extract(epoch from passage.departed_at - trips.departure)::float8
        ) order by passage.position
      ) as passages
    from trips join stop_passages passage on passage.trip_id = trips.id
    where trips.status = 'tracked' ${only}
    group by trips.id
    order by trips.service_day, trips.departure, trips.id`
  // What is asked of the files and of the calendar once for each service day, not for each trip.
  const days = new Map<string, { inSemester: boolean; startsAt: number }>()
  return rows.map(({ id, day, line, plate, departure, took, passages }) => {
    if (!days.has(day)) {
      const startsAt = new ServiceTime(0).toLuxon(day).toMillis()
      days.set(day, { inSemester: data.serviceDay(day).inSemester, startsAt })
    }
    const { inSemester, startsAt } = days.get(day)!
    return {
      id,
      line,
      serviceDay: day,
      inSemester,
      time: new ServiceTime((departure.getTime() - startsAt) / 1000),
      plate,
      ...(took !== null && { took }),
      passages: passages.map(([position, reached, departed]): PastPassage => ({
        position,
        ...(reached !== null && { reached }),
        ...(departed !== null && { departed }),
      })),
    }
  })
}

/**
 * Reads the fixes the tracked trips of one service day kept, by the trip's id: each trip's in their order. A
 * trip the tables hold no fix of isn't among them.
 */
export async function readFixes(sql: postgres.TransactionSql, day: string): Promise<Map<number, PastFix[]>> {
  const rows = await sql<{ id: number; departure: Date; times: Date[]; progress: number[] }[]>`
    select trips.id, trips.departure, fixes.times, fixes.progress
    from trips join trip_fixes fixes on fixes.trip_id = trips.id
    where trips.service_day = ${day} and trips.status = 'tracked'`
  return new Map(
    rows.map(({ id, departure, times, progress }) => [
      id,
      times.map((time, i) => ({ after: (time.getTime() - departure.getTime()) / 1000, s: progress[i] })),
    ]),
  )
}
