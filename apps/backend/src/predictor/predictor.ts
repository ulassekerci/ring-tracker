import type postgres from 'postgres'
import type { Data, Departure, Line, ServiceDay } from '../data/load.ts'
import { readRecentHistory } from './history.ts'
import { lineInStatus, profileOf } from './profile.ts'
import type { PastTrip, Profile } from './profile.ts'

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
  /** The lines and semester statuses whose estimates show, as `lineInStatus` names them. */
  private readonly shown: Set<string>

  constructor(run: number | undefined, history: PastTrip[], shown: { line: string; inSemester: boolean }[]) {
    this.run = run
    this.history = history
    this.shown = new Set(shown.map(({ line, inSemester }) => lineInStatus(line, inSemester)))
  }

  /** How many past tracked trips it learns from. */
  get trips(): number {
    return this.history.length
  }

  /** Whether a line's estimates show on a service day: what the replay found of it in the day's semester status. */
  showsEstimates(line: Pick<Line, 'id'>, day: Pick<ServiceDay, 'inSemester'>): boolean {
    return this.shown.has(lineInStatus(line.id, day.inSemester))
  }

  /** The profile of one departure on a service day, made as the replay makes the one it scores. */
  profileOf(day: Pick<ServiceDay, 'date' | 'inSemester'>, departure: Departure): Profile | undefined {
    return profileOf(this.history, day, departure)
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
  const shown = await tx<{ line: string; in_semester: boolean }[]>`
    select line, in_semester from replay_results where estimates_show`
  const history = await readRecentHistory(tx, data, today)
  return new Predictor(
    run,
    history,
    shown.map((row) => ({ line: row.line, inSemester: row.in_semester })),
  )
}
