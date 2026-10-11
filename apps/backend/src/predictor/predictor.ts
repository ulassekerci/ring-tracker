import type postgres from 'postgres'
import type { Data, Departure, Line, ServiceDay } from '../data/load.ts'
import { readRecentHistory } from './history.ts'
import { drivenOf, priorReads } from './pace.ts'
import type { Driven } from './pace.ts'
import { lineInStatus, profileOf, tripDurationOf } from './profile.ts'
import type { PastTrip, Profile } from './profile.ts'
import type { ByBus, ByHorizon, Factors } from './range.ts'

/** What the replay found of a line in one semester status, as the backend reads it. */
export interface LineResult {
  /** The line's id. */
  line: string
  inSemester: boolean
  /** Whether the line's estimates show. */
  estimatesShow: boolean
  /** The factors of a range, by the bus it is of and in each horizon. */
  factors: ByBus<ByHorizon<Factors>>
}

/**
 * The predictor as the backend holds it: the history it learns from and the replay's results, both as one
 * finished nightly run left them. With no finished run it has no history, and no line shows estimates.
 */
export class Predictor {
  /** The predictor with no finished nightly run. */
  static readonly none = new Predictor(undefined, [], [])

  /** The id of the nightly run it is from: a later run's is higher. None with no finished run. */
  readonly run: number | undefined
  /** The past tracked trips it learns from. */
  private readonly history: PastTrip[]
  /** The replay's results of each line in each semester status, as `lineInStatus` names them. */
  private readonly results: Map<string, LineResult>

  constructor(run: number | undefined, history: PastTrip[], results: LineResult[]) {
    this.run = run
    this.history = history
    this.results = new Map(results.map((result) => [lineInStatus(result.line, result.inSemester), result]))
  }

  /** How many past tracked trips it learns from. */
  get trips(): number {
    return this.history.length
  }

  /** Whether a line's estimates show on a service day: what the replay found of it in the day's semester status. */
  showsEstimates(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): boolean {
    return this.resultOf(line, day)?.estimatesShow ?? false
  }

  /**
   * The factors a tracked bus's range is scaled by on a line and service day, in each horizon. None on a line
   * whose estimates don't show that day.
   */
  trackedFactors(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): ByHorizon<Factors> | undefined {
    const result = this.resultOf(line, day)
    return result?.estimatesShow ? result.factors.tracked : undefined
  }

  /**
   * The factors a ghost bus's range is scaled by on a line and service day, in each horizon. A line whose
   * estimates don't show has them too: when its ghost bus is finished is read from that range. None on a line
   * the replay has no result of.
   */
  ghostFactors(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): ByHorizon<Factors> | undefined {
    return this.resultOf(line, day)?.factors.ghost
  }

  /** The profile of one departure on a service day, made as the replay makes the one it scores. */
  profileOf(day: Pick<ServiceDay, 'date' | 'inSemester'>, departure: Departure): Profile | undefined {
    return profileOf(this.history, day, departure)
  }

  /**
   * How long a trip of one departure on a service day takes from its start to its arrival, in seconds: the
   * median of the past trips its profile is of that arrived. None when none did.
   */
  tripDuration(day: Pick<ServiceDay, 'date' | 'inSemester'>, departure: Departure): number | undefined {
    return tripDurationOf(this.history, day, departure)
  }

  /**
   * A vehicle's past trips on a line over the 7 service days before `day`, each with its pairs against its own
   * profile, as the replay keeps them: what the prior of a pace on that day reads.
   */
  drivenBefore(plate: string, line: Pick<Line, 'id' | 'places'>, day: string): Driven[] {
    const reads = priorReads({ plate, line: line.id, serviceDay: day })
    return this.history.flatMap((trip): Driven[] => {
      if (!reads(trip)) return []
      const { serviceDay, inSemester, time } = trip
      return [drivenOf(trip, profileOf(this.history, { date: serviceDay, inSemester }, { line, time }))]
    })
  }

  /** What the replay found of a line in a service day's semester status. */
  private resultOf(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): LineResult | undefined {
    return this.results.get(lineInStatus(line.id, day.inSemester))
  }
}

/**
 * Reads the predictor from the last finished nightly run, for a backend whose service day is `today`. `tx`
 * holds one snapshot, so the history and the replay's results are of the same run.
 */
export async function readPredictor(
  tx: postgres.TransactionSql,
  data: Pick<Data, 'serviceDay'>,
  today: string,
): Promise<Predictor> {
  const [{ run }] = await tx<{ run: number | null }[]>`select max(id) as run from nightly_runs`
  if (run === null) return Predictor.none
  const results = await tx<ResultRow[]>`
    select line, in_semester, estimates_show, ghost_f_low_up_to_10_min, ghost_f_high_up_to_10_min,
      ghost_f_low_beyond, ghost_f_high_beyond, tracked_f_low_up_to_10_min, tracked_f_high_up_to_10_min,
      tracked_f_low_beyond, tracked_f_high_beyond
    from replay_results`
  const history = await readRecentHistory(tx, data, today)
  return new Predictor(
    run,
    history,
    results.map((row) => ({
      line: row.line,
      inSemester: row.in_semester,
      estimatesShow: row.estimates_show,
      factors: {
        ghost: {
          upTo10Min: { low: row.ghost_f_low_up_to_10_min, high: row.ghost_f_high_up_to_10_min },
          beyond: { low: row.ghost_f_low_beyond, high: row.ghost_f_high_beyond },
        },
        tracked: {
          upTo10Min: { low: row.tracked_f_low_up_to_10_min, high: row.tracked_f_high_up_to_10_min },
          beyond: { low: row.tracked_f_low_beyond, high: row.tracked_f_high_beyond },
        },
      },
    })),
  )
}

/** A row of the replay's results, in what the backend reads of it. */
interface ResultRow {
  line: string
  in_semester: boolean
  estimates_show: boolean
  ghost_f_low_up_to_10_min: number
  ghost_f_high_up_to_10_min: number
  ghost_f_low_beyond: number
  ghost_f_high_beyond: number
  tracked_f_low_up_to_10_min: number
  tracked_f_high_up_to_10_min: number
  tracked_f_low_beyond: number
  tracked_f_high_beyond: number
}
