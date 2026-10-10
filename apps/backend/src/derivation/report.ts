import { dayAfter } from '../data/load.ts'
import type { Line, ServiceDay } from '../data/load.ts'
import type { RefusedLeaveEvent } from '../trips/trips.ts'

/** The zone a time is printed in, so that it reads as a clock on campus does. */
const zone = 'Europe/Istanbul'

/** What the derivation made of one line's departures, in the service days of one nightly run. */
export interface LineCounts {
  /** The line's id. */
  id: string
  name: string
  /** The tracked trips that arrived. */
  arrived: number
  /** The tracked trips that were lost. */
  lost: number
  ghostBus: number
  blind: number
}

/** What the derivation did in one nightly run. */
export interface DerivationReport {
  /** The service days it derived, in the order it did. */
  days: string[]
  /** How many of those days have a timetable. */
  withTimetable: number
  /** How many have none, and so no trips. */
  noTimetable: number
  /** Every line, in the order of `lines.json`. */
  lines: LineCounts[]
  /** The leave-events the start rule refused because the windows of more than one line held them. */
  refused: RefusedLeaveEvent[]
}

/** The report of a run that hasn't derived a day yet. */
export function newReport(lines: Line[]): DerivationReport {
  return {
    days: [],
    withTimetable: 0,
    noTimetable: 0,
    lines: lines.map(({ id, name }) => ({ id, name, arrived: 0, lost: 0, ghostBus: 0, blind: 0 })),
    refused: [],
  }
}

/** Notes a service day of the run. */
export function noteDay(report: DerivationReport, day: ServiceDay): void {
  report.days.push(day.date)
  if (day.noTimetable) report.noTimetable++
  else report.withTimetable++
}

/**
 * A report as `pnpm nightly-run` prints it: the days it derived, a line for each line that has a departure in them
 * and one for all of them, then the leave-events the start rule refused.
 */
export function reportText(report: DerivationReport): string {
  const { withTimetable, noTimetable } = report
  const days = `${counted(withTimetable, 'service day')} with a timetable, ${figure(noTimetable)} with none`
  const lines = [`${stretches(report.days).join(', ')}: ${days}.`]

  const withDepartures = report.lines.filter((counts) => departures(counts) > 0)
  if (withDepartures.length === 0) lines.push('No departures.')
  else {
    const table = [
      ['', 'departures', 'tracked', 'arrived', 'lost', 'ghost bus', 'blind'],
      ...withDepartures.map((counts) => cells(counts.name, counts)),
      cells('all', total(withDepartures)),
    ]
    const widths = table[0]!.map((_, column) => Math.max(...table.map((line) => line[column]!.length)))
    // The counts are set to the right, the names to the left.
    const aligned = (cell: string, column: number) =>
      column >= 1 ? cell.padStart(widths[column]!) : cell.padEnd(widths[column]!)
    lines.push(...table.map((line) => line.map(aligned).join('  ').trimEnd()))
  }

  if (report.refused.length > 0) {
    lines.push(`${counted(report.refused.length, 'leave-event')} refused, in the windows of more than one line:`)
    for (const { plate, time, firstStop, lines: held } of report.refused) {
      const at = time.setZone(zone).toFormat('yyyy-MM-dd HH:mm:ss')
      lines.push(`  ${at}  ${plate} at ${firstStop}: ${held.map(({ name }) => name).join(', ')}`)
    }
  }
  return lines.join('\n')
}

/**
 * Service days as the stretches they make, in their order: a day by itself as its date, and days that follow
 * each other as the first and the last, `2026-10-05..2026-10-09`.
 */
function stretches(days: string[]): string[] {
  const made: { first: string; last: string }[] = []
  for (const day of days.toSorted()) {
    const latest = made.at(-1)
    if (latest && dayAfter(latest.last) === day) latest.last = day
    else made.push({ first: day, last: day })
  }
  return made.map(({ first, last }) => (first === last ? first : `${first}..${last}`))
}

/** How many departures a line's counts are of. */
const departures = ({ arrived, lost, ghostBus, blind }: LineCounts) => arrived + lost + ghostBus + blind

/** The counts of several lines as one. */
function total(lines: LineCounts[]): LineCounts {
  const all = { id: '', name: 'all', arrived: 0, lost: 0, ghostBus: 0, blind: 0 }
  for (const { arrived, lost, ghostBus, blind } of lines) {
    all.arrived += arrived
    all.lost += lost
    all.ghostBus += ghostBus
    all.blind += blind
  }
  return all
}

/** A line of the table. */
function cells(name: string, counts: LineCounts): string[] {
  const { arrived, lost, ghostBus, blind } = counts
  return [name, departures(counts), arrived + lost, arrived, lost, ghostBus, blind].map((cell) =>
    typeof cell === 'number' ? figure(cell) : cell,
  )
}

/** A count as it is printed: 10,061. */
const figure = (count: number) => count.toLocaleString('en-US')

/** A count with what it counts: 1 service day, 354 service days. */
const counted = (count: number, noun: string) => `${figure(count)} ${noun}${count === 1 ? '' : 's'}`
