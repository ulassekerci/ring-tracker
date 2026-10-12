import type postgres from 'postgres'
import { dayBefore, daysBefore } from '../data/load.ts'
import type { Data, Line } from '../data/load.ts'
import { Arrivals } from './fit.ts'
import { readFixes, readHistory } from './history.ts'
import type { StoredTrip } from './history.ts'
import { Numbers } from './numbers.ts'
import { drivenOf, Pace, priorDays } from './pace.ts'
import type { Driven } from './pace.ts'
import { percentileAcross } from './percentile.ts'
import { profileOf } from './profile.ts'
import type { PastFix, Profile } from './profile.ts'
import { horizonOf } from './range.ts'
import type { ByBus, ByHorizon, Horizon } from './range.ts'
import type { RangeFit, ReplayReport, ReplayResult } from './report.ts'
import { trackedEstimates } from './tracked.ts'
import type { TrackedEstimates } from './tracked.ts'

/** The replay scores the tracked trips of this many service days, up to the one that just ended. */
const lastDays = 365

/** A line and semester status starts showing estimates at this many scored trips. */
const startsShowingAt = 30

/** Once it shows them, it stops under this many. */
const stopsShowingUnder = 20

/** A line and semester status fits its own factors in a horizon from this many trips there. */
const ownFactorsFrom = 30

/** What the replay keeps of one line in one semester status. */
interface Scores {
  line: Line
  inSemester: boolean
  /** Its past tracked trips, which its departures' profiles are made from. */
  past: StoredTrip[]
  scoredTrips: number
  /** Its scored trips' arrival errors as ghost buses, early or late, in minutes. */
  ghostErrors: Numbers
  /** The same as tracked buses. */
  trackedErrors: ByHorizon<Numbers>
  /** How their arrivals fell against their ranges. */
  arrivals: ByBus<ByHorizon<Arrivals>>
}

/** The estimates the replay made of one tracked trip from one of its fixes. */
export interface Replayed extends TrackedEstimates {
  trip: StoredTrip
  fix: PastFix
}

/**
 * The replay: walks forward through the tracked trips of the last 365 service days before `today`, and scores
 * each as a ghost bus and as a tracked bus, estimated from the trips of earlier days only. As a tracked bus a
 * trip is estimated from each of its fixes, with its vehicle's pace then. On the arrivals of those estimates it
 * fits the factors of the range. The replay replaces the results table with what it found, from scratch but for
 * one thing: a line and semester status that showed estimates keeps showing them with fewer scored trips than
 * it takes to start.
 *
 * `watch` is handed every estimate it makes of a tracked trip, as it makes them: the backend's own are checked
 * against those.
 */
export async function replay(
  tx: postgres.TransactionSql,
  data: Pick<Data, 'lines' | 'serviceDay'>,
  today: string,
  watch?: (made: Replayed) => void,
): Promise<ReplayReport> {
  const startedAt = performance.now()
  const days = { first: daysBefore(today, lastDays), last: dayBefore(today) }
  const history = await readHistory(tx, data)
  const shown = await tx<{ line: string; in_semester: boolean }[]>`
    select line, in_semester from replay_results where estimates_show`

  const scores = data.lines.flatMap((line) =>
    [true, false].map((inSemester): Scores => ({
      line,
      inSemester,
      past: history.filter((trip) => trip.line === line.id && trip.inSemester === inSemester),
      scoredTrips: 0,
      ghostErrors: new Numbers(),
      trackedErrors: { upTo10Min: new Numbers(), beyond: new Numbers() },
      arrivals: byBusAndHorizon(() => new Arrivals()),
    })),
  )

  // It walks day by day, and holds a day's profiles and fixes only while it scores the day. A pace reads its
  // vehicle's trips of the day and of the days before on any line, so those are kept with their pairs alone,
  // and the walk starts that many days before the first one it scores.
  const readFrom = daysBefore(days.first, priorDays)
  const walked = history.filter((trip) => trip.serviceDay >= readFrom && trip.serviceDay <= days.last)
  let lately: Driven[] = []
  for (const [day, trips] of Map.groupBy(walked, (trip) => trip.serviceDay)) {
    const since = daysBefore(day, priorDays)
    lately = lately.filter(({ trip }) => trip.serviceDay >= since)
    const replayed = trips.flatMap((trip) => {
      const kept = scores.find(({ line, inSemester }) => line.id === trip.line && inSemester === trip.inSemester)
      // A trip of a line the files no longer have is left out.
      if (!kept) return []
      const { line, inSemester } = kept
      const profile = profileOf(kept.past, { date: day, inSemester }, { line, time: trip.time })
      const driven = drivenOf(trip, profile)
      lately.push(driven)
      return profile ? [{ kept, trip, profile, driven }] : []
    })
    if (day < days.first) continue
    const fixes = await readFixes(tx, day)
    for (const { kept, trip, profile, driven } of replayed) {
      score(kept, trip, profile, fixes.get(trip.id) ?? [], () => new Pace(driven, lately), watch)
    }
  }

  // The pooled factors are fitted on every line and semester status as one.
  const pooled = byBusAndHorizon((bus, horizon) =>
    Arrivals.factors(scores.map(({ arrivals }) => arrivals[bus][horizon])),
  )
  const results = scores.map((kept): ReplayResult => {
    const { line, inSemester, scoredTrips, arrivals } = kept
    const showed = shown.some((row) => row.line === line.id && row.in_semester === inSemester)
    return {
      line: line.id,
      name: line.name,
      inSemester,
      scoredTrips,
      estimatesShow: scoredTrips >= (showed ? stopsShowingUnder : startsShowingAt),
      showedBefore: showed,
      ...p90s([kept]),
      ranges: byBusAndHorizon((bus, horizon): RangeFit => {
        const scored = arrivals[bus][horizon]
        const own = scored.trips >= ownFactorsFrom
        const factors = own ? Arrivals.factors([scored]) : pooled[bus][horizon]
        return { factors, pooled: !own, estimates: scored.estimates, inside: scored.inside(factors) }
      }),
    }
  })

  await tx`delete from replay_results`
  const rows = results.map(({ line, inSemester, scoredTrips, estimatesShow, ranges: { ghost, tracked } }) => ({
    line,
    in_semester: inSemester,
    scored_trips: scoredTrips,
    estimates_show: estimatesShow,
    ghost_f_low_up_to_10_min: ghost.upTo10Min.factors.low,
    ghost_f_high_up_to_10_min: ghost.upTo10Min.factors.high,
    ghost_f_low_beyond: ghost.beyond.factors.low,
    ghost_f_high_beyond: ghost.beyond.factors.high,
    tracked_f_low_up_to_10_min: tracked.upTo10Min.factors.low,
    tracked_f_high_up_to_10_min: tracked.upTo10Min.factors.high,
    tracked_f_low_beyond: tracked.beyond.factors.low,
    tracked_f_high_beyond: tracked.beyond.factors.high,
  }))
  await tx`insert into replay_results ${tx(rows)}`

  const all: ReplayReport['all'] = {
    scoredTrips: results.reduce((sum, result) => sum + result.scoredTrips, 0),
    ...p90s(scores),
    // An arrival is inside its range or not by the factors its line and semester status gets.
    ranges: byBusAndHorizon((bus, horizon) => {
      const found = results.map(({ ranges }) => ranges[bus][horizon])
      return {
        factors: pooled[bus][horizon],
        pooled: true,
        estimates: found.reduce((sum, { estimates }) => sum + estimates, 0),
        inside: found.reduce((sum, { inside }) => sum + inside, 0),
      }
    }),
  }
  return { days, results, all, seconds: (performance.now() - startedAt) / 1000 }
}

/**
 * Scores one tracked trip against its profile, and adds what it found to its line and semester status's
 * scores. As a ghost bus: at each stop it reached, how far its departure's estimate is from when it got there.
 * As a tracked bus: from each of its fixes, the same at each stop it reached after the fix, with the estimate
 * counted from the fix at its vehicle's pace then. Where the stop has a spread, the arrival is set against the
 * estimate's range too.
 *
 * A trip that reached no stop isn't scored.
 */
function score(
  kept: Scores,
  trip: StoredTrip,
  profile: Profile,
  fixes: PastFix[],
  paceOf: () => Pace,
  watch?: (made: Replayed) => void,
) {
  const reached = trip.passages.flatMap(({ position, reached }) =>
    reached === undefined || position >= kept.line.places.length ? [] : [{ position, at: reached }],
  )
  if (reached.length === 0) return
  kept.scoredTrips++
  const spreads = profile.spreads()
  for (const { position, at } of reached) {
    const estimate = profile.toStop(position)
    kept.ghostErrors.push(Math.abs(estimate - at) / 60)
    const spread = spreads[position]
    if (spread) kept.arrivals.ghost[horizonOf(estimate)].add(trip, at - estimate, spread)
  }

  const pace = paceOf()
  for (const fix of fixes) {
    const made = trackedEstimates(profile, pace, trip.passages, fix)
    watch?.({ trip, fix, ...made })
    for (const { position, at } of reached) {
      if (at <= fix.after) continue
      const estimate = made.stopTimes[position]
      const ahead = horizonOf(estimate - fix.after)
      kept.trackedErrors[ahead].push(Math.abs(estimate - at) / 60)
      const spread = made.spreads[position]
      if (spread) kept.arrivals.tracked[ahead].add(trip, at - estimate, spread, made.pace)
    }
  }
}

/** Something of a ghost bus's estimates and of a tracked bus's, in each horizon, each made from which it is of. */
const byBusAndHorizon = <T>(make: (bus: keyof ByBus<T>, horizon: Horizon) => T): ByBus<ByHorizon<T>> => ({
  ghost: { upTo10Min: make('ghost', 'upTo10Min'), beyond: make('ghost', 'beyond') },
  tracked: { upTo10Min: make('tracked', 'upTo10Min'), beyond: make('tracked', 'beyond') },
})

/** The 90th percentiles of the arrival errors of some lines and semester statuses as one, as a result gives them. */
const p90s = (kept: Pick<Scores, 'ghostErrors' | 'trackedErrors'>[]): Pick<ReplayResult, 'p90' | 'trackedP90'> => ({
  p90: p90(kept.map(({ ghostErrors }) => ghostErrors)),
  trackedP90: {
    upTo10Min: p90(kept.map(({ trackedErrors }) => trackedErrors.upTo10Min)),
    beyond: p90(kept.map(({ trackedErrors }) => trackedErrors.beyond)),
  },
})

/** The 90th percentile of the numbers of several lists as one. Null with none. */
const p90 = (numbers: Numbers[]) =>
  numbers.some(({ length }) => length > 0)
    ? percentileAcross(numbers.flatMap((some) => some.sortedLists()), 0.9)
    : null
