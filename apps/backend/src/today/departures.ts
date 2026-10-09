import type { DateTime } from 'luxon'
import { serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data, Line, NoTimetable, ServiceDay } from '../data/load.ts'

/** A departure that hasn't finished. */
export interface UnfinishedDeparture {
  line: Line
  /** Its departure time. */
  time: DateTime
  /** Not departed until its departure time, and a ghost bus from then. */
  state: 'notDeparted' | 'ghostBus'
}

/** A line that had a departure on the service day and has none left. */
export interface FinishedLine {
  line: Line
  /**
   * Its next first departure, and the service day that is on. None when no timetable entered has one, and
   * none before a day with no timetable.
   */
  nextFirstDeparture?: { serviceDay: string; time: DateTime }
}

/** When the timetable is back after a day with no timetable. */
export interface TimetableBack {
  /** The next service day with a timetable. */
  serviceDay: string
  /** Each line's first departure that day, in the order of the lines. A line that doesn't run then has none. */
  firstDepartures: { line: Line; time: DateTime }[]
}

/** What a service day says of having no timetable: of itself, and of the day after it. */
export interface NoTimetableDays {
  /**
   * Why the day has no timetable, and when the timetable is back if a later day with one is entered.
   * Undefined on a day that has one.
   */
  day?: NoTimetable & { back?: TimetableBack }
  /** Why the day after has no timetable. Undefined when it has one. */
  nextDay?: NoTimetable
}

/**
 * One service day's departures, and what the clock alone makes of them: no vehicle is matched to a departure
 * yet. With no profile, a ghost bus is finished when its window closes. A day with no timetable has none.
 */
export class Departures {
  /** What the day says of having no timetable: of itself, and of the day after it. */
  readonly noTimetable: NoTimetableDays
  /** In the order they depart. */
  private readonly departures: { line: Line; time: DateTime; finishedAt: DateTime }[]
  /** The lines that have a departure on the day, each with when its last one is finished. */
  private readonly lines: (FinishedLine & { finishedAt: DateTime })[]

  constructor(data: Pick<Data, 'lines' | 'serviceDay'>, day: string) {
    const { noTimetable, departures } = data.serviceDay(day)
    const nextDay = data.serviceDay(dayAfter(day)).noTimetable
    this.noTimetable = {
      ...(noTimetable && { day: { ...noTimetable, back: timetableBack(data, day) } }),
      ...(nextDay && { nextDay }),
    }
    this.departures = departures.map(({ line, time, window }) => ({
      line,
      time: time.toLuxon(day),
      finishedAt: window.to.toLuxon(day),
    }))
    this.lines = data.lines.flatMap((line) => {
      const finishedAt = this.departures.findLast((departure) => departure.line === line)?.finishedAt
      if (!finishedAt) return []
      // Before a day with no timetable no line names its next first departure: the day after says why, once.
      return { line, finishedAt, nextFirstDeparture: nextDay ? undefined : nextFirstDeparture(data, line, day) }
    })
  }

  /** The departures that haven't finished at `time`, in the order they depart. */
  unfinished(time: DateTime): UnfinishedDeparture[] {
    return this.departures
      .filter((departure) => time < departure.finishedAt)
      .map(({ line, time: departs }) => ({ line, time: departs, state: time < departs ? 'notDeparted' : 'ghostBus' }))
  }

  /** The lines that have no departure left at `time`, of those that had one, in the order of the lines. */
  finishedLines(time: DateTime): FinishedLine[] {
    return this.lines
      .filter((line) => time >= line.finishedAt)
      .map(({ line, nextFirstDeparture }) => ({ line, nextFirstDeparture }))
  }
}

/**
 * How many days ahead a line's next first departure and the timetable's return are looked for. A day with no
 * timetable is passed over, and after the last semester entered every day is one.
 */
const lookAhead = 90

/** The service days after `day`, as far ahead as is looked. */
function* daysAhead(day: string) {
  let next = day
  for (let ahead = 1; ahead <= lookAhead; ahead++) yield (next = dayAfter(next))
}

/** When a line first departs on service day `day`, of that day's departures. Undefined when it doesn't run then. */
const firstDepartureTime = (departures: ServiceDay['departures'], line: Line, day: string) =>
  departures.find((departure) => departure.line === line)?.time.toLuxon(day)

/** A line's first departure after service day `day`, on the next day with a timetable that runs it. */
function nextFirstDeparture(data: Pick<Data, 'serviceDay'>, line: Line, day: string) {
  for (const next of daysAhead(day)) {
    const time = firstDepartureTime(data.serviceDay(next).departures, line, next)
    if (time) return { serviceDay: next, time }
  }
  return undefined
}

/** The next service day with a timetable after `day`, and each line's first departure on it. */
function timetableBack(data: Pick<Data, 'lines' | 'serviceDay'>, day: string): TimetableBack | undefined {
  for (const next of daysAhead(day)) {
    const { noTimetable, departures } = data.serviceDay(next)
    if (noTimetable) continue
    const firstDepartures = data.lines.flatMap((line) => {
      const time = firstDepartureTime(departures, line, next)
      return time ? [{ line, time }] : []
    })
    return { serviceDay: next, firstDepartures }
  }
  return undefined
}

/** The service day after `day`. */
const dayAfter = (day: string) => serviceDayOf(new ServiceTime(0).toLuxon(day).plus({ days: 1 }))
