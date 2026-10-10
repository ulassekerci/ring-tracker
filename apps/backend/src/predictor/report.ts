import { figure, tableLines } from '../printed-table.ts'

/** What the replay found of one line in one semester status. */
export interface ReplayResult {
  /** The line's id. */
  line: string
  name: string
  inSemester: boolean
  /** How many of its tracked trips were scored. */
  scoredTrips: number
  /** Whether its estimates show. */
  estimatesShow: boolean
  /**
   * The 90th percentile of its scored trips' arrival errors as ghost buses, early or late, in minutes. Null
   * with no scored trip.
   */
  p90: number | null
  /** The same of their arrival errors as tracked buses. */
  trackedP90: ByHorizon<number | null>
}

/**
 * Something of a tracked bus's estimates by their horizon: of those that put the stop up to 10 min ahead of
 * the fix they were made from, and of those that put it beyond.
 */
export interface ByHorizon<T> {
  upTo10Min: T
  beyond: T
}

/** What the replay did in one nightly run. */
export interface ReplayReport {
  /** The service days whose tracked trips it scored: the first and the last. */
  days: { first: string; last: string }
  /** Every line in semester and out of it, in the order of `lines.json`. */
  results: ReplayResult[]
  /** Every line and semester status as one. */
  all: Pick<ReplayResult, 'scoredTrips' | 'p90' | 'trackedP90'>
  /** How long it took, in seconds. */
  seconds: number
}

/**
 * A replay's report as `pnpm nightly-run` prints it: the days it replayed, a line for each line in semester and
 * out of it and one for all of them, then how long it took.
 */
export function replayText(report: ReplayReport): string {
  const { first, last } = report.days
  const errors = ({ p90, trackedP90 }: ReplayReport['all']) => [
    minutes(p90),
    minutes(trackedP90.upTo10Min),
    minutes(trackedP90.beyond),
  ]
  const table = [
    ['', '', 'scored trips', 'as a ghost bus', 'tracked, up to 10 min ahead', 'tracked, beyond', 'estimates'],
    ...report.results.map((result) => [
      result.name,
      result.inSemester ? 'in semester' : 'out of semester',
      figure(result.scoredTrips),
      ...errors(result),
      result.estimatesShow ? 'show' : "don't show",
    ]),
    ['all', '', figure(report.all.scoredTrips), ...errors(report.all), ''],
  ]
  return [
    `The replay of ${first}..${last}, each tracked trip as a ghost bus and as a tracked bus, by its arrival error p90:`,
    // The figures are set to the right, the words to the left.
    ...tableLines(table, (column) => column >= 2 && column <= 5),
    `The replay took ${Math.round(report.seconds)} s.`,
  ].join('\n')
}

/** An arrival error as it is printed: 3.72 min. Nothing where there is none. */
const minutes = (error: number | null) => (error === null ? '' : `${error.toFixed(2)} min`)
