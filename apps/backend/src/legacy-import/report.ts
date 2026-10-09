import { DateTime } from 'luxon'
import { serviceDayOf } from '../data/load.ts'

/** The zone a time is printed in, so that it reads as a clock on campus does. */
const zone = 'Europe/Istanbul'

/** The legacy sources. A row that two of them hold is taken from the one named first. */
export const sources = ['ring_history', 'ring_archive', 'backup'] as const

export type Source = (typeof sources)[number]

/** What a run of the import did with one source's rows. */
export interface SourceCounts {
  /** The rows the source gave. */
  read: number
  /** Those of them the import took: the rows no source named before this one holds. */
  taken: number
  /** The observations written from them. */
  observations: number
  /** The listings written that open with one of them. */
  listings: number
  /** The earliest time a row read has. None where the source gave no row with a time. */
  first?: Date
  /** The latest time a row read has. */
  last?: Date
}

/** What a run of the import did. */
export interface LegacyImportReport {
  sources: Record<Source, SourceCounts>
  /** The legacy id an earlier run wrote last, which this run read on from. 0 when no run wrote any. */
  after: number
  /** Where the logger's record begins, which this run stopped at. Null when the logger has no record yet. */
  begins: Date | null
  /** The rows taken that can't be observations. */
  leftOut: { noTime: number; noPlateOrPosition: number }
  /** The listings of an earlier run that this run's rows carried on. */
  carriedOn: number
}

const noCounts = (): SourceCounts => ({ read: 0, taken: 0, observations: 0, listings: 0 })

/** The report of a run that hasn't read a row yet. */
export function newReport(after: number, begins: Date | null): LegacyImportReport {
  return {
    sources: { ring_history: noCounts(), ring_archive: noCounts(), backup: noCounts() },
    after,
    begins,
    leftOut: { noTime: 0, noPlateOrPosition: 0 },
    carriedOn: 0,
  }
}

/** Notes that a source's rows reach as far as `time`, early or late. */
export function noteTime(counts: SourceCounts, time: Date): void {
  if (!counts.first || time < counts.first) counts.first = time
  if (!counts.last || time > counts.last) counts.last = time
}

/** A report as the command prints it: a line for each source and one for all of them, then what else to know. */
export function reportText(report: LegacyImportReport): string {
  const all = total(sources.map((source) => report.sources[source]))
  const table = [
    ['', 'rows read', 'taken', 'observations', 'listings', 'first day', 'last day'],
    ...sources.map((source) => cells(source, report.sources[source])),
    cells('all', all),
  ]
  const widths = table[0]!.map((_, column) => Math.max(...table.map((line) => line[column]!.length)))
  // The counts are set to the right, the names and days to the left.
  const aligned = (cell: string, column: number) =>
    column >= 1 && column <= 4 ? cell.padStart(widths[column]!) : cell.padEnd(widths[column]!)
  const lines = table.map((line) => line.map(aligned).join('  ').trimEnd())
  lines.push('A row that two sources hold is taken from the one listed first.')

  if (report.after > 0) lines.push(`Read on from legacy id ${report.after}, the last an earlier run wrote.`)
  if (report.begins) {
    const begins = DateTime.fromJSDate(report.begins, { zone }).toFormat('yyyy-MM-dd HH:mm:ss')
    lines.push(`Stopped at ${begins}, where the logger's record begins.`)
  }
  const { noTime, noPlateOrPosition } = report.leftOut
  const leftOut = noTime + noPlateOrPosition
  if (leftOut > 0) {
    const why = `${figure(noTime)} with no time, ${figure(noPlateOrPosition)} with no plate or no position`
    lines.push(`${counted(leftOut, 'row')} left out: ${why}.`)
  }
  if (report.carriedOn > 0) lines.push(`${counted(report.carriedOn, 'listing')} of an earlier run carried on.`)
  if (all.observations === 0 && all.listings === 0 && report.carriedOn === 0) lines.push('Nothing written.')
  return lines.join('\n')
}

/** The counts of several sources as one. */
function total(counts: SourceCounts[]): SourceCounts {
  const all = noCounts()
  for (const { read, taken, observations, listings, first, last } of counts) {
    all.read += read
    all.taken += taken
    all.observations += observations
    all.listings += listings
    if (first) noteTime(all, first)
    if (last) noteTime(all, last)
  }
  return all
}

/** A line of the table. */
function cells(name: string, counts: SourceCounts): string[] {
  const { read, taken, observations, listings, first, last } = counts
  return [name, figure(read), figure(taken), figure(observations), figure(listings), day(first), day(last)]
}

/** The service day a time is on. */
function day(time: Date | undefined): string {
  return time ? serviceDayOf(DateTime.fromJSDate(time)) : '-'
}

/** A count as it is printed: 903,221. */
const figure = (count: number) => count.toLocaleString('en-US')

/** A count with what it counts: 1 row, 214 rows. */
const counted = (count: number, noun: string) => `${figure(count)} ${noun}${count === 1 ? '' : 's'}`
