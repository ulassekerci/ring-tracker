import type postgres from 'postgres'
import type { Data, Departure, Line, ServiceDay } from '../data/load.ts'
import { readRecentHistory } from './history.ts'
import { drivenOf, priorReads } from './pace.ts'
import type { Driven } from './pace.ts'
import { lineInStatus, profileOf } from './profile.ts'
import type { PastTrip, Profile } from './profile.ts'
import type { ByHorizon, Factors } from './range.ts'

/** What the replay found of a line and semester status whose estimates show, as the backend reads it. */
export interface ShownResult {
  /** The line's id. */
  line: string
  inSemester: boolean
  /** The factors of a tracked bus's range, in each horizon. */
  trackedFactors: ByHorizon<Factors>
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
  /** The replay's results of the lines and semester statuses whose estimates show, as `lineInStatus` names them. */
  private readonly shown: Map<string, ShownResult>

  constructor(run: number | undefined, history: PastTrip[], shown: ShownResult[]) {
    this.run = run
    this.history = history
    this.shown = new Map(shown.map((result) => [lineInStatus(result.line, result.inSemester), result]))
  }

  /** How many past tracked trips it learns from. */
  get trips(): number {
    return this.history.length
  }

  /** Whether a line's estimates show on a service day: what the replay found of it in the day's semester status. */
  showsEstimates(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): boolean {
    return this.shown.has(lineInStatus(line.id, day.inSemester))
  }

  /**
   * The factors a tracked bus's range is scaled by on a line and service day, in each horizon. None on a line
   * whose estimates don't show that day.
   */
  trackedFactors(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): ByHorizon<Factors> | undefined {
    return this.shown.get(lineInStatus(line.id, day.inSemester))?.trackedFactors
  }

  /** The profile of one departure on a service day, made as the replay makes the one it scores. */
  profileOf(day: Pick<ServiceDay, 'date' | 'inSemester'>, departure: Departure): Profile | undefined {
    return profileOf(this.history, day, departure)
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
  const shown = await tx<ShownRow[]>`
    select line, in_semester, tracked_f_low_up_to_10_min, tracked_f_high_up_to_10_min, tracked_f_low_beyond,
      tracked_f_high_beyond
    from replay_results where estimates_show`
  const history = await readRecentHistory(tx, data, today)
  return new Predictor(
    run,
    history,
    shown.map((row) => ({
      line: row.line,
      inSemester: row.in_semester,
      trackedFactors: {
        upTo10Min: { low: row.tracked_f_low_up_to_10_min, high: row.tracked_f_high_up_to_10_min },
        beyond: { low: row.tracked_f_low_beyond, high: row.tracked_f_high_beyond },
      },
    })),
  )
}

/** A row of the replay's results, in what the backend reads of it. */
interface ShownRow {
  line: string
  in_semester: boolean
  tracked_f_low_up_to_10_min: number
  tracked_f_high_up_to_10_min: number
  tracked_f_low_beyond: number
  tracked_f_high_beyond: number
}
