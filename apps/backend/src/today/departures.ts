import type { DateTime } from 'luxon'
import { dayAfter, serviceDayOf } from '../data/load.ts'
import type { Data, Departure, Line, NoTimetable, ServiceDay } from '../data/load.ts'
import type { Predictor } from '../predictor/predictor.ts'
import { ghostRanges } from '../predictor/range.ts'
import type { Range } from '../predictor/range.ts'
import type { KeptFix, TrackedTrip } from '../trips/trips.ts'
import { Estimates, latestFix } from './estimates.ts'
import type { LatestEstimates } from './estimates.ts'
import type { OnTheMap, Starts } from './starts.ts'

/** A departure that hasn't finished. */
export type UnfinishedDeparture = UnstartedDeparture | StartedDeparture

/** A departure no vehicle has started. */
export interface UnstartedDeparture {
  line: Line
  /** Its departure time. */
  time: DateTime
  /**
   * Not departed until its departure time. From then it is due while a vehicle is expected for it, and a
   * ghost bus otherwise.
   */
  state: 'notDeparted' | 'due' | 'ghostBus'
  /** The plates of the listed vehicles expected for it, the one nearest its first stop first. */
  expected: string[]
  /**
   * Its stop times: when it is likely at each stop of its line's stop order, counted from its departure
   * time. None on a line whose estimates don't show, and none when it has no profile.
   */
  stopTimes?: DateTime[]
  /**
   * When it is likely to depart each stop of its line's stop order but the first and the last, counted from its
   * departure time. It has them with its stop times.
   */
  departedTimes?: DateTime[]
  /**
   * A ghost bus's range at each of those stops, in seconds after its departure time, as it is at that time. None
   * at a stop too few past trips have a time at. A ghost bus with stop times has them.
   */
  ranges?: (Range | undefined)[]
}

/**
 * A departure a vehicle started, while that vehicle's trip is on the map: tracked, or a ghost bus once it has
 * lost its tracking.
 */
export interface StartedDeparture {
  line: Line
  /** Its departure time. */
  time: DateTime
  state: OnTheMap
  trip: TrackedTrip
  /** The trip's latest fix, which its estimates count from. A ghost bus names no vehicle, and keeps it. */
  fix: KeptFix
  /**
   * Its arrival estimates: a ghost bus's are the ones made at its fix. None on a line whose estimates don't
   * show, and none when it has no profile.
   */
  estimates?: LatestEstimates
}

/**
 * The plates of the listed vehicles expected for each departure that has an expected vehicle, in the order
 * they are named. A departure whose expected vehicles upstream doesn't list has none to name.
 */
export type ExpectedVehicles = ReadonlyMap<Departure, string[]>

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
 * One service day's departures, and what the starts that stand, the expected vehicles and the clock make of
 * them. A departure a vehicle started is as its start says while its trip is on the map, tracked or a ghost bus
 * that lost its tracking, and finished once the trip is over. One no vehicle started is as the clock and its
 * expected vehicles have it. A day with no timetable has none.
 *
 * The predictor says which lines show estimates on the day, and gives a departure of such a line its stop times:
 * one no vehicle started has them counted from its departure time, and a tracked one from its latest fix. A
 * ghost bus has its range at each stop with them. One that lost its tracking keeps those of its last fix.
 *
 * A ghost bus is finished once even the late end of its range has it at its last stop, on a line whose
 * estimates don't show too, and never while a range at another stop is still open. With no profile it is
 * finished when its window closes, and so is one that lost its tracking.
 */
export class Departures {
  /** What the day says of having no timetable: of itself, and of the day after it. */
  readonly noTimetable: NoTimetableDays
  /** The lines whose estimates don't show on the day. */
  readonly noEstimates: ReadonlySet<Line>
  /** In the order they depart. `finishedAt` is when one no vehicle started is finished. */
  private readonly departures: {
    departure: Departure
    time: DateTime
    finishedAt: DateTime
    stopTimes?: DateTime[]
    departedTimes?: DateTime[]
    ghostRanges?: (Range | undefined)[]
  }[]
  /** The lines that have a departure on the day. */
  private readonly lines: FinishedLine[]
  /** The estimates of the day's tracked trips. */
  private readonly estimates: Estimates

  constructor(data: Pick<Data, 'lines' | 'serviceDay'>, serviceDay: ServiceDay, predictor: Predictor) {
    const { date: day, noTimetable, departures } = serviceDay
    const nextDay = data.serviceDay(dayAfter(day)).noTimetable
    this.noTimetable = {
      ...(noTimetable && { day: { ...noTimetable, back: timetableBack(data, day) } }),
      ...(nextDay && { nextDay }),
    }
    this.noEstimates = new Set(data.lines.filter((line) => !predictor.showsEstimates(line, serviceDay)))
    this.estimates = new Estimates(predictor, serviceDay)
    this.departures = departures.map((departure) => {
      const time = departure.time.toLuxon(day)
      // The profile isn't held: what is read from it is.
      const profile = predictor.profileOf(serviceDay, departure)
      const factors = predictor.ghostFactors(departure.line, serviceDay)
      const ranges = profile && factors && ghostRanges(profile, factors)
      const shows = !this.noEstimates.has(departure.line)
      return {
        departure,
        time,
        finishedAt: ranges
          ? time.plus({ seconds: lastStopBy(profile!.toStop(ranges.length - 1), ranges) })
          : departure.window.to.toLuxon(day),
        ...(profile &&
          shows && {
            stopTimes: profile.estimates(time),
            departedTimes: profile.departedEstimates(time),
            ghostRanges: ranges,
          }),
      }
    })
    this.lines = data.lines.flatMap((line) => {
      if (!departures.some((departure) => departure.line === line)) return []
      // Before a day with no timetable no line names its next first departure: the day after says why, once.
      return { line, nextFirstDeparture: nextDay ? undefined : nextFirstDeparture(data, line, day) }
    })
  }

  /**
   * The departures that haven't finished at `time`, in the order they depart. `expected` is as it is at
   * `time`: a vehicle that hasn't started its departure 3 min after the departure time is no longer expected
   * for it, so a departure is due for that long at most.
   */
  unfinished(time: DateTime, starts: Starts, expected: ExpectedVehicles = new Map()): UnfinishedDeparture[] {
    const estimates = this.estimates.of(starts)
    return this.departures.flatMap((known): UnfinishedDeparture[] => {
      const { departure, time: departs, finishedAt, stopTimes, departedTimes, ghostRanges: ranges } = known
      const { line } = departure
      const start = starts.get(departure)
      if (start?.onTheMap) {
        const { trip, onTheMap: state } = start
        const made = estimates.get(trip)
        // A ghost bus that lost its tracking is finished by the range made at its last fix, as one that never
        // started is by its own. With none, it is finished when one that never started would be.
        const lastStop = made && departs.plus({ seconds: lastStopBy(made.stopTimes.at(-1)!, made.ranges) })
        if (state === 'ghostBus' && time >= (lastStop ?? finishedAt)) return []
        const shown = made && !this.noEstimates.has(line) && { estimates: made }
        return [{ line, time: departs, state, trip, fix: latestFix(trip), ...shown }]
      }
      if (start || time >= finishedAt) return []
      const state = time < departs ? 'notDeparted' : expected.has(departure) ? 'due' : 'ghostBus'
      const unstarted: UnstartedDeparture = { line, time: departs, state, expected: expected.get(departure) ?? [] }
      if (stopTimes) unstarted.stopTimes = stopTimes
      if (departedTimes) unstarted.departedTimes = departedTimes
      if (state === 'ghostBus' && ranges) unstarted.ranges = ranges
      return [unstarted]
    })
  }

  /** The lines that have no departure left at `time`, of those that had one, in the order of the lines. */
  finishedLines(time: DateTime, starts: Starts): FinishedLine[] {
    const unfinished = new Set(this.unfinished(time, starts).map(({ line }) => line))
    return this.lines.filter(({ line }) => !unfinished.has(line))
  }
}

/**
 * By when a ghost bus is at its line's last stop, in whole seconds after its departure time: the late end of
 * its range there. With no range there, it is `likely`, its likely time at the stop. It is never before the
 * late end of a range at a stop before it, so that no stop's range is cut short.
 */
function lastStopBy(likely: number, ranges: (Range | undefined)[]): number {
  return Math.round(Math.max(likely, ...ranges.map((range) => range?.to ?? 0)))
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
