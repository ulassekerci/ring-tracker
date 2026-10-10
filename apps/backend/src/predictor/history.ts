import type postgres from 'postgres'
import { ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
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
  /** Each with its times as seconds after the departure time. */
  passages: [position: number, reached: number | null, departed: number | null][]
}

/**
 * Reads what the predictor learns from: every tracked trip the derivation has made that has a stop passage, in
 * the order of their service days. A service day's semester status is what the files say of it now.
 */
export async function readHistory(
  sql: postgres.TransactionSql,
  data: Pick<Data, 'serviceDay'>,
): Promise<StoredTrip[]> {
  // The passages come as JSON: a number array's null would come back as not a number.
  const rows = await sql<HistoryRow[]>`
    select trips.id, trips.service_day::text as day, trips.line, trips.plate, trips.departure,
      json_agg(
        json_build_array(
          passage.position,
          extract(epoch from passage.reached_at - trips.departure)::float8,
          extract(epoch from passage.departed_at - trips.departure)::float8
        ) order by passage.position
      ) as passages
    from trips join stop_passages passage on passage.trip_id = trips.id
    where trips.status = 'tracked'
    group by trips.id
    order by trips.service_day, trips.departure, trips.id`
  // What is asked of the files and of the calendar once for each service day, not for each trip.
  const days = new Map<string, { inSemester: boolean; startsAt: number }>()
  return rows.map(({ id, day, line, plate, departure, passages }) => {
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
