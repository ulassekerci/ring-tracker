import type postgres from 'postgres'
import { dayBefore, daysBefore } from '../data/load.ts'
import type { Data, Line } from '../data/load.ts'
import { readHistory } from './history.ts'
import { percentile } from './percentile.ts'
import { profileOf } from './profile.ts'
import type { PastTrip } from './profile.ts'
import type { ReplayReport, ReplayResult } from './report.ts'

/** The replay scores the tracked trips of this many service days, up to the one that just ended. */
const lastDays = 365

/** A line and semester status starts showing estimates at this many scored trips. */
const startsShowingAt = 30

/** Once it shows them, it stops under this many. */
const stopsShowingUnder = 20

/**
 * The replay: walks forward through the tracked trips of the last 365 service days before `today`, and scores
 * each as a ghost bus, estimated from the trips of earlier days only. It replaces the results table with what
 * it found, from scratch but for one thing: a line and semester status that showed estimates keeps showing
 * them with fewer scored trips than it takes to start.
 */
export async function replay(
  tx: postgres.TransactionSql,
  data: Pick<Data, 'lines' | 'serviceDay'>,
  today: string,
): Promise<ReplayReport> {
  const startedAt = performance.now()
  const days = { first: daysBefore(today, lastDays), last: dayBefore(today) }
  const history = await readHistory(tx, data)
  const shown = await tx<{ line: string; in_semester: boolean }[]>`
    select line, in_semester from replay_results where estimates_show`

  const everyError: number[] = []
  const results = data.lines.flatMap((line) =>
    [true, false].map((inSemester): ReplayResult => {
      const trips = history.filter((trip) => trip.line === line.id && trip.inSemester === inSemester)
      const errors: number[] = []
      let scoredTrips = 0
      for (const trip of trips) {
        if (trip.serviceDay < days.first || trip.serviceDay > days.last) continue
        const atStops = arrivalErrors(line, trips, trip)
        if (atStops.length === 0) continue
        scoredTrips++
        for (const error of atStops) errors.push(error)
      }
      for (const error of errors) everyError.push(error)
      const showed = shown.some((row) => row.line === line.id && row.in_semester === inSemester)
      const estimatesShow = scoredTrips >= (showed ? stopsShowingUnder : startsShowingAt)
      return { line: line.id, name: line.name, inSemester, scoredTrips, estimatesShow, p90: p90(errors) }
    }),
  )

  await tx`delete from replay_results`
  const rows = results.map(({ line, inSemester, scoredTrips, estimatesShow }) => ({
    line,
    in_semester: inSemester,
    scored_trips: scoredTrips,
    estimates_show: estimatesShow,
  }))
  await tx`insert into replay_results ${tx(rows)}`

  const scoredTrips = results.reduce((sum, result) => sum + result.scoredTrips, 0)
  const seconds = (performance.now() - startedAt) / 1000
  return { days, results, all: { scoredTrips, p90: p90(everyError) }, seconds }
}

/**
 * A tracked trip's arrival errors as a ghost bus, in minutes: at each stop it reached, how far its departure's
 * estimate is from when it got there, early or late, with the estimate made from `history`'s trips of earlier
 * days. None for a trip with no profile.
 */
function arrivalErrors(line: Line, history: PastTrip[], trip: PastTrip): number[] {
  const day = { date: trip.serviceDay, inSemester: trip.inSemester }
  const profile = profileOf(history, day, { line, time: trip.time })
  if (!profile) return []
  return trip.passages.flatMap(({ position, reached }) =>
    reached === undefined || position >= line.places.length
      ? []
      : [Math.abs(profile.toStop(position) - reached) / 60],
  )
}

/** The 90th percentile of some arrival errors. Null with none. */
const p90 = (errors: number[]) => (errors.length > 0 ? percentile(errors, 0.9) : null)
