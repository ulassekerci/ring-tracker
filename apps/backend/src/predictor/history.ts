import type postgres from 'postgres'
import { ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import type { PastPassage, PastTrip } from './profile.ts'

/** What the tables hold of one tracked trip: its row, and its stop passages in the order of their positions. */
interface HistoryRow {
  day: string
  line: string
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
): Promise<PastTrip[]> {
  // The passages come as JSON: a number array's null would come back as not a number.
  const rows = await sql<HistoryRow[]>`
    select trips.service_day::text as day, trips.line, trips.departure,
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
  return rows.map(({ day, line, departure, passages }) => {
    if (!days.has(day)) {
      const startsAt = new ServiceTime(0).toLuxon(day).toMillis()
      days.set(day, { inSemester: data.serviceDay(day).inSemester, startsAt })
    }
    const { inSemester, startsAt } = days.get(day)!
    return {
      line,
      serviceDay: day,
      inSemester,
      time: new ServiceTime((departure.getTime() - startsAt) / 1000),
      passages: passages.map(([position, reached, departed]): PastPassage => ({
        position,
        ...(reached !== null && { reached }),
        ...(departed !== null && { departed }),
      })),
    }
  })
}
