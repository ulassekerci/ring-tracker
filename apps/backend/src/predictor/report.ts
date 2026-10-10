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
}

/** What the replay did in one nightly run. */
export interface ReplayReport {
  /** The service days whose tracked trips it scored: the first and the last. */
  days: { first: string; last: string }
  /** Every line in semester and out of it, in the order of `lines.json`. */
  results: ReplayResult[]
  /** Every line and semester status as one. */
  all: Pick<ReplayResult, 'scoredTrips' | 'p90'>
  /** How long it took, in seconds. */
  seconds: number
}

/**
 * A replay's report as `pnpm nightly-run` prints it: the days it replayed, a line for each line in semester and
 * out of it and one for all of them, then how long it took.
 */
export function replayText(report: ReplayReport): string {
  const { first, last } = report.days
  const table = [
    ['', '', 'scored trips', 'arrival error p90', 'estimates'],
    ...report.results.map((result) => [
      result.name,
      result.inSemester ? 'in semester' : 'out of semester',
      figure(result.scoredTrips),
      minutes(result.p90),
      result.estimatesShow ? 'show' : "don't show",
    ]),
    ['all', '', figure(report.all.scoredTrips), minutes(report.all.p90), ''],
  ]
  return [
    `The replay of ${first}..${last}, each tracked trip as a ghost bus:`,
    // The figures are set to the right, the words to the left.
    ...tableLines(table, (column) => column === 2 || column === 3),
    `The replay took ${Math.round(report.seconds)} s.`,
  ].join('\n')
}

/** An arrival error as it is printed: 3.7 min. Nothing where there is none. */
const minutes = (error: number | null) => (error === null ? '' : `${error.toFixed(1)} min`)
