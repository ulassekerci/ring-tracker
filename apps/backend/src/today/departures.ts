import type { DateTime } from 'luxon'
import { serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data, Line } from '../data/load.ts'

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
  /** Its next first departure, and the service day that is on. None when no timetable entered has one. */
  nextFirstDeparture?: { serviceDay: string; time: DateTime }
}

/**
 * One service day's departures, and what the clock alone makes of them: no vehicle is matched to a departure
 * yet. With no profile, a ghost bus is finished when its window closes.
 */
export class Departures {
  /** In the order they depart. */
  private readonly departures: { line: Line; time: DateTime; finishedAt: DateTime }[]
  /** The lines that have a departure on the day, each with when its last one is finished. */
  private readonly lines: (FinishedLine & { finishedAt: DateTime })[]

  constructor(data: Pick<Data, 'lines' | 'serviceDay'>, day: string) {
    this.departures = data.serviceDay(day).departures.map(({ line, time, window }) => ({
      line,
      time: time.toLuxon(day),
      finishedAt: window.to.toLuxon(day),
    }))
    this.lines = data.lines.flatMap((line) => {
      const finishedAt = this.departures.findLast((departure) => departure.line === line)?.finishedAt
      if (!finishedAt) return []
      return { line, finishedAt, nextFirstDeparture: nextFirstDeparture(data, line, day) }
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
 * How many days ahead a line's next first departure is looked for. A day with no timetable is passed over, and
 * after the last semester entered every day is one.
 */
const lookAhead = 90

/** A line's first departure after service day `day`, on the next day with a timetable that runs it. */
function nextFirstDeparture(data: Pick<Data, 'serviceDay'>, line: Line, day: string) {
  let next = day
  for (let ahead = 1; ahead <= lookAhead; ahead++) {
    next = dayAfter(next)
    const first = data.serviceDay(next).departures.find((departure) => departure.line === line)
    if (first) return { serviceDay: next, time: first.time.toLuxon(next) }
  }
  return undefined
}

/** The service day after `day`. */
const dayAfter = (day: string) => serviceDayOf(new ServiceTime(0).toLuxon(day).plus({ days: 1 }))
