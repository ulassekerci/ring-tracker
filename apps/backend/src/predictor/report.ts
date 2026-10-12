import { figure, tableLines } from '../printed-table.ts'
import type { ByBus, ByHorizon, Factors } from './range.ts'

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
  /** Whether they showed before this run. */
  showedBefore: boolean
  /**
   * The 90th percentile of its scored trips' arrival errors as ghost buses, early or late, in minutes. Null
   * with no scored trip.
   */
  p90: number | null
  /** The same of their arrival errors as tracked buses. */
  trackedP90: ByHorizon<number | null>
  /** What it found of their estimates' ranges. */
  ranges: ByBus<ByHorizon<RangeFit>>
}

/**
 * The ntfy messages of a replay: one for each line and semester status whose estimates start or stop showing,
 * with its scored trips.
 */
export function estimatesMessages(report: ReplayReport): string[] {
  return report.results.flatMap(({ name, inSemester, scoredTrips, estimatesShow, showedBefore }) => {
    if (estimatesShow === showedBefore) return []
    const status = inSemester ? 'in semester' : 'out of semester'
    const trips = `${figure(scoredTrips)} scored ${scoredTrips === 1 ? 'trip' : 'trips'}`
    return [`${name} ${estimatesShow ? 'starts' : 'stops'} showing estimates ${status}, with ${trips}.`]
  })
}

/** What the replay found of the ranges of some scored estimates. */
export interface RangeFit {
  /** The factors their ranges are built with. */
  factors: Factors
  /** Whether those are the pooled ones: the line and semester status has too few trips there for its own. */
  pooled: boolean
  /** How many of the estimates have a range. */
  estimates: number
  /** How many of those arrivals were inside it. */
  inside: number
}

/** What the replay did in one nightly run. */
export interface ReplayReport {
  /** The service days whose tracked trips it scored: the first and the last. */
  days: { first: string; last: string }
  /** Every line in semester and out of it, in the order of `lines.json`. */
  results: ReplayResult[]
  /** Every line and semester status as one. Its factors are the pooled ones. */
  all: Pick<ReplayResult, 'scoredTrips' | 'p90' | 'trackedP90' | 'ranges'>
  /** How long it took, in seconds. */
  seconds: number
}

/**
 * A replay's report as `pnpm nightly-run` prints it: the days it replayed, then two tables with a line for each
 * line in semester and out of it and one for all of them, then how long it took. The first table is of the
 * estimates' arrival errors, and the second of their ranges.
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
  const ranges = ({ ghost, tracked }: ReplayReport['all']['ranges'], marked: boolean) =>
    [ghost.upTo10Min, ghost.beyond, tracked.upTo10Min, tracked.beyond].flatMap((found) => [
      `${found.factors.low.toFixed(2)} / ${found.factors.high.toFixed(2)}${marked && found.pooled ? ' pooled' : ''}`,
      found.estimates > 0 ? `${((100 * found.inside) / found.estimates).toFixed(1)}%` : '',
    ])
  const headings = ['ghost bus, up to 10 min', 'ghost bus, beyond', 'tracked, up to 10 min ahead', 'tracked, beyond']
  const rangesTable = [
    ['', '', ...headings.flatMap((heading) => [heading, 'inside'])],
    ...report.results.map((result) => [
      result.name,
      result.inSemester ? 'in semester' : 'out of semester',
      ...ranges(result.ranges, true),
    ]),
    ['all', '', ...ranges(report.all.ranges, false)],
  ]
  return [
    `The replay of ${first}..${last}, each tracked trip as a ghost bus and as a tracked bus, by its arrival error p90:`,
    // The figures are set to the right, the words to the left.
    ...tableLines(table, (column) => column >= 2 && column <= 5),
    'The ranges of those estimates, by their factors, f_low / f_high, and the share of arrivals inside the range:',
    ...tableLines(rangesTable, (column) => column >= 2 && column % 2 === 1),
    `The replay took ${Math.round(report.seconds)} s.`,
  ].join('\n')
}

/** An arrival error as it is printed: 3.72 min. Nothing where there is none. */
const minutes = (error: number | null) => (error === null ? '' : `${error.toFixed(2)} min`)
