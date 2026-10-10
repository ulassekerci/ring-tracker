import type postgres from 'postgres'
import { ServiceTime } from '../data/load.ts'
import type { Data } from '../data/load.ts'
import type { PastFix, PastPassage, PastTrip } from './profile.ts'

/** A past tracked trip with the fixes it kept, which the replay estimates it from. */
export interface TripWithFixes extends PastTrip {
  /** In their order. None for a trip the tables hold no fix of. */
  fixes: PastFix[]
}

/**
 * What the tables hold of one tracked trip: its row, its stop passages in the order of their positions, and
 * its fixes.
 */
interface HistoryRow {
  day: string
  line: string
  plate: string
  departure: Date
  /** Each with its times as seconds after the departure time. */
  passages: [position: number, reached: number | null, departed: number | null][]
  times: Date[] | null
  progress: number[] | null
}

/**
 * Reads what the predictor learns from: every tracked trip the derivation has made that has a stop passage, in
 * the order of their service days, each with its fixes. A service day's semester status is what the files say
 * of it now.
 */
export async function readHistory(
  sql: postgres.TransactionSql,
  data: Pick<Data, 'serviceDay'>,
): Promise<TripWithFixes[]> {
  // The passages come as JSON: a number array's null would come back as not a number.
  const rows = await sql<HistoryRow[]>`
    select trips.service_day::text as day, trips.line, trips.plate, trips.departure,
      json_agg(
        json_build_array(
          passage.position,
          extract(epoch from passage.reached_at - trips.departure)::float8,
          extract(epoch from passage.departed_at - trips.departure)::float8
        ) order by passage.position
      ) as passages,
      fixes.times, fixes.progress
    from trips join stop_passages passage on passage.trip_id = trips.id
      left join trip_fixes fixes on fixes.trip_id = trips.id
    where trips.status = 'tracked'
    group by trips.id, fixes.trip_id
    order by trips.service_day, trips.departure, trips.id`
  // What is asked of the files and of the calendar once for each service day, not for each trip.
  const days = new Map<string, { inSemester: boolean; startsAt: number }>()
  return rows.map(({ day, line, plate, departure, passages, times, progress }) => {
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
      plate,
      passages: passages.map(([position, reached, departed]): PastPassage => ({
        position,
        ...(reached !== null && { reached }),
        ...(departed !== null && { departed }),
      })),
      fixes: (times ?? []).map((time, i) => ({
        after: (time.getTime() - departure.getTime()) / 1000,
        s: progress![i],
      })),
    }
  })
}
