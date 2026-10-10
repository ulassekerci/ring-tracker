import type postgres from 'postgres'
import { dayBefore, daysBefore } from '../data/load.ts'
import type { Data, Line } from '../data/load.ts'
import { readHistory } from './history.ts'
import type { TripWithFixes } from './history.ts'
import { Pace, priorDays } from './pace.ts'
import type { Driven } from './pace.ts'
import { percentile } from './percentile.ts'
import { profileOf } from './profile.ts'
import type { Profile } from './profile.ts'
import type { ByHorizon, ReplayReport, ReplayResult } from './report.ts'

/** The replay scores the tracked trips of this many service days, up to the one that just ended. */
const lastDays = 365

/** A line and semester status starts showing estimates at this many scored trips. */
const startsShowingAt = 30

/** Once it shows them, it stops under this many. */
const stopsShowingUnder = 20

/** A tracked bus's estimates are scored apart where they put the stop beyond this far ahead, in seconds. */
const horizon = 10 * 60

/** A past tracked trip as the replay reads it: against its own profile, made from the trips of earlier days. */
interface Replayed extends Driven {
  trip: TripWithFixes
  /** None when no trip of an earlier day counts for it. */
  profile?: Profile
}

/** Arrival errors, early or late, in minutes: of trips as ghost buses, and as tracked buses. */
interface Errors {
  ghost: number[]
  tracked: ByHorizon<number[]>
}

/**
 * The replay: walks forward through the tracked trips of the last 365 service days before `today`, and scores
 * each as a ghost bus and as a tracked bus, estimated from the trips of earlier days only. As a tracked bus a
 * trip is estimated from each of its fixes, with its vehicle's pace then. The replay replaces the results table
 * with what it found, from scratch but for one thing: a line and semester status that showed estimates keeps
 * showing them with fewer scored trips than it takes to start.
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

  // Each line in semester and out of it, with the trips the replay scores there and the ones of the days
  // before that their paces read. A pace reads its vehicle's trips on any line.
  const readFrom = daysBefore(days.first, priorDays)
  const ofVehicles = new Map<string, Replayed[]>()
  const ofLines = data.lines.flatMap((line) =>
    [true, false].map((inSemester) => {
      const past = history.filter((trip) => trip.line === line.id && trip.inSemester === inSemester)
      const trips = past
        .filter((trip) => trip.serviceDay >= readFrom && trip.serviceDay <= days.last)
        .map((trip): Replayed => {
          const day = { date: trip.serviceDay, inSemester }
          const profile = profileOf(past, day, { line, time: trip.time })
          return { trip, profile, pairs: profile?.pairs(trip) ?? [] }
        })
      for (const replayed of trips) {
        const { plate } = replayed.trip
        ofVehicles.set(plate, [...(ofVehicles.get(plate) ?? []), replayed])
      }
      return { line, inSemester, trips }
    }),
  )

  const all = noErrors()
  const results = ofLines.map(({ line, inSemester, trips }): ReplayResult => {
    const errors = noErrors()
    let scoredTrips = 0
    for (const replayed of trips) {
      if (replayed.trip.serviceDay < days.first) continue
      if (score(line, replayed, ofVehicles.get(replayed.trip.plate)!, errors)) scoredTrips++
    }
    for (const error of errors.ghost) all.ghost.push(error)
    for (const error of errors.tracked.upTo10Min) all.tracked.upTo10Min.push(error)
    for (const error of errors.tracked.beyond) all.tracked.beyond.push(error)
    const showed = shown.some((row) => row.line === line.id && row.in_semester === inSemester)
    const estimatesShow = scoredTrips >= (showed ? stopsShowingUnder : startsShowingAt)
    return { line: line.id, name: line.name, inSemester, scoredTrips, estimatesShow, ...p90s(errors) }
  })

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
  return { days, results, all: { scoredTrips, ...p90s(all) }, seconds }
}

/**
 * Scores one tracked trip, and adds its arrival errors to `errors`. As a ghost bus: at each stop it reached,
 * how far its departure's estimate is from when it got there. As a tracked bus: from each of its fixes, the
 * same at each stop it reached after the fix, with the estimate counted from the fix at its vehicle's pace
 * then. `ofVehicle` are the trips of its vehicle.
 *
 * A trip with no profile isn't scored, and neither is one that reached no stop. It says whether the trip was.
 */
function score(line: Line, { trip, profile, pairs }: Replayed, ofVehicle: Driven[], errors: Errors): boolean {
  if (!profile) return false
  const reached = trip.passages.flatMap(({ position, reached }) =>
    reached === undefined || position >= line.places.length ? [] : [{ position, at: reached }],
  )
  if (reached.length === 0) return false
  for (const { position, at } of reached) errors.ghost.push(Math.abs(profile.toStop(position) - at) / 60)

  const pace = new Pace({ trip, pairs }, ofVehicle)
  for (const fix of trip.fixes) {
    const estimates = profile.estimatesFrom(fix, pace.at(fix.after))
    for (const { position, at } of reached) {
      if (at <= fix.after) continue
      const estimate = estimates[position]
      const ahead = estimate - fix.after <= horizon ? 'upTo10Min' : 'beyond'
      errors.tracked[ahead].push(Math.abs(estimate - at) / 60)
    }
  }
  return true
}

/** No arrival errors yet, to add to. */
const noErrors = (): Errors => ({ ghost: [], tracked: { upTo10Min: [], beyond: [] } })

/** The 90th percentiles of some arrival errors, as a result gives them. */
const p90s = ({ ghost, tracked }: Errors): Pick<ReplayResult, 'p90' | 'trackedP90'> => ({
  p90: p90(ghost),
  trackedP90: { upTo10Min: p90(tracked.upTo10Min), beyond: p90(tracked.beyond) },
})

/** The 90th percentile of some arrival errors. Null with none. */
const p90 = (errors: number[]) => (errors.length > 0 ? percentile(errors, 0.9) : null)
