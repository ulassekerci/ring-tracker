import type { DateTime } from 'luxon'
import { daysBefore } from '../data/load.ts'
import type { Departure, Line, ServiceDay, ServiceTime } from '../data/load.ts'
import { around } from '../trips/passages.ts'
import { percentile, percentileOfSorted } from './percentile.ts'

/** A past tracked trip, as the predictor learns from it. */
export interface PastTrip {
  /** Its line's id. */
  line: string
  serviceDay: string
  /** Whether its service day is in semester. */
  inSemester: boolean
  /** Its departure time. */
  time: ServiceTime
  /** The vehicle that drove it. */
  plate: string
  /** Its stop passages, in its line's stop order. It has at least one. */
  passages: PastPassage[]
}

/** A stop passage of a past trip, its times counted from the trip's departure time, in seconds. */
export interface PastPassage {
  /** Where the stop is in the line's stop order, counted from 0. */
  position: number
  reached?: number
  departed?: number
}

/** A fix of a trip that its projection kept, its time counted from the trip's departure time, in seconds. */
export interface PastFix {
  after: number
  /** The trip's progress along its line's path there, in metres. */
  s: number
}

/** Two times of a trip's stop passages, one after the other, with what a profile says of them. */
export interface Pair {
  /** When the later one is, as a service time on the trip's service day, in seconds. */
  endedAt: number
  /** How long the trip took from one to the other, in seconds. */
  took: number
  /** How long the profile's median takes, in seconds. */
  median: number
}

/**
 * How far past trips' times are spread around their median, in seconds: from their 10th percentile up to it,
 * and from it up to their 90th. A range is built from the two.
 */
export interface Spread {
  low: number
  high: number
}

/** A line in one semester status, which is what a profile's trips are of, as a key. `line` is the line's id. */
export const lineInStatus = (line: string, inSemester: boolean) => `${line} ${inSemester}`

/** A profile learns from the trips of the service days up to this many days before its departure's. */
export const lastDays = 182

/** The fewest trips those days, and the stretch around the departure time, are taken with. */
export const fewest = 8

/** The trips that count departed within this of the departure's service time, in seconds. */
const within = 30 * 60

/** A spread is read from the times of at least this many trips. */
const fewestForSpread = 5

/** A place along a line's path where one time of a stop passage is taken. */
interface Mark {
  position: number
  gives: 'reached' | 'departed'
  /** How far along the path it is, in metres. */
  s: number
}

/** Where each stop's two marks are among a line's marks, by the stop's position. −1 for a mark it lacks. */
interface MarksOfStops {
  reached: number[]
  departed: number[]
}

/** A mark with the median time a trip is there, in seconds after the departure time. */
type TimedMark = Mark & { after: number }

/**
 * What the past trips that count for one departure say of it: how long after the departure time they got to
 * each stop. Its median is the estimate.
 */
export class Profile {
  /** The past trips it is of. */
  readonly trips: PastTrip[]
  /** Where a time is taken, each with its median time, in the order a trip passes them. */
  private readonly marks: TimedMark[]
  /** Where each stop's two marks are in that order, by the stop's position. */
  private readonly markOf: MarksOfStops
  /** The trips' times at each mark, in seconds after their departure times and in the trips' order. */
  private readonly times: Float64Array[]
  /** The mark each stop's time is taken at, by the stop's position: where it is reached, and the first departed. */
  private readonly stopMarks: number[]
  /** The median time to each stop of the line's stop order, in seconds after the departure time. */
  private readonly toStops: number[]
  /**
   * The median time to where each stop but the line's first and last is departed, in seconds after the
   * departure time, in the line's stop order.
   */
  private readonly toDepartedMarks: number[]
  /** The spreads counted from a mark, by where the mark is in the marks' order: each worked out when asked for. */
  private readonly spreadsFromMarks = new Map<number, (Spread | undefined)[]>()

  private constructor(trips: PastTrip[], marks: TimedMark[], markOf: MarksOfStops, times: Float64Array[]) {
    this.trips = trips
    this.marks = marks
    this.markOf = markOf
    this.times = times
    this.stopMarks = markOf.reached.map((reached, position) => (position === 0 ? markOf.departed[0] : reached))
    this.toStops = this.stopMarks.map((mark) => marks[mark].after)
    this.toDepartedMarks = markOf.departed.slice(1, -1).map((mark) => marks[mark].after)
  }

  /** The profile of these past trips on a line. None when they have no time at a stop the line has. */
  static of(line: Pick<Line, 'places'>, trips: PastTrip[]): Profile | undefined {
    const last = line.places.length - 1
    const marks = line.places
      .flatMap((place, position): Mark[] => [
        ...(position > 0 ? [{ position, gives: 'reached' as const, s: place - around }] : []),
        ...(position < last ? [{ position, gives: 'departed' as const, s: place + around }] : []),
      ])
      .sort((a, b) => a.s - b.s)
    const markOf: MarksOfStops = { reached: line.places.map(() => -1), departed: line.places.map(() => -1) }
    marks.forEach((mark, i) => (markOf[mark.gives][mark.position] = i))
    // The trips' times at each mark, not a number where a trip has none. A passage at a position the line
    // doesn't have gives none.
    const times = marks.map(() => new Float64Array(trips.length).fill(NaN))
    trips.forEach((trip, i) => {
      for (const { position, reached, departed } of trip.passages) {
        const [reachedAt, departedAt] = [times[markOf.reached[position]], times[markOf.departed[position]]]
        if (reached !== undefined && reachedAt) reachedAt[i] = reached
        if (departed !== undefined && departedAt) departedAt[i] = departed
      }
    })
    const timed = marks.flatMap((mark, i): TimedMark[] => {
      const known = times[i].filter((time) => !Number.isNaN(time))
      return known.length > 0 ? [{ ...mark, after: percentile(known, 0.5) }] : []
    })
    if (timed.length === 0) return undefined
    // A mark no trip has a time at is read between the ones around it, and none is before the one before it:
    // two marks' medians can be of different trips.
    let latest = -Infinity
    const filled = marks.map((mark) => {
      latest = Math.max(latest, readAlong(timed, mark.s))
      return { ...mark, after: latest }
    })
    return new Profile(trips, filled, markOf, times)
  }

  /**
   * The median time to the stop at a position, in seconds after the departure time: when a trip reaches it,
   * and at the first stop when it departs it.
   */
  toStop(position: number): number {
    return this.toStops[position]
  }

  /**
   * When a departure no vehicle has started is likely at each stop of its line's stop order: its departure
   * time and the median time to the stop. A departure that is not departed or due is given these alone, with
   * no range.
   */
  estimates(departure: DateTime): DateTime[] {
    return countedFrom(departure, this.toStops)
  }

  /**
   * When a departure no vehicle has started is likely to depart each stop of its line's stop order but the
   * first and the last: its departure time and the median time to where the stop is departed. They have no
   * range.
   */
  departedEstimates(departure: DateTime): DateTime[] {
    return countedFrom(departure, this.toDepartedMarks)
  }

  /**
   * How far the past trips' times to each stop of the line's stop order are spread, counted from their
   * departure times, as a ghost bus's range reads them. None at a stop under 5 past trips have a time at.
   */
  spreads(): (Spread | undefined)[] {
    return this.stopMarks.map((mark) => spreadOf(this.times[mark].filter((time) => !Number.isNaN(time))))
  }

  /**
   * The same counted from the latest stop passage a tracked trip is known to have made, as its range reads
   * them: how far the past trips' times from there to each stop are spread, read trip by trip. `passages` are
   * the trip's, and a time of theirs is known when it is up to `after`, in seconds after the departure time. A
   * trip with none known is counted from where its line's first stop is departed.
   *
   * None at a stop that isn't ahead of there, and none where under 5 past trips have both times.
   */
  spreadsFrom(passages: PastPassage[], after: number): (Spread | undefined)[] {
    let latest = this.stopMarks[0]
    for (const { position, reached, departed } of passages) {
      const [reachedMark, departedMark] = [this.markOf.reached[position], this.markOf.departed[position]]
      if (reached !== undefined && reached <= after && reachedMark > latest) latest = reachedMark
      if (departed !== undefined && departed <= after && departedMark > latest) latest = departedMark
    }
    let spreads = this.spreadsFromMarks.get(latest)
    if (!spreads) {
      const from = this.times[latest]
      const took = new Float64Array(this.trips.length)
      spreads = this.stopMarks.map((mark) => {
        if (mark <= latest) return undefined
        const to = this.times[mark]
        let trips = 0
        for (let i = 0; i < to.length; i++) {
          // Not a number for a trip that lacks either time.
          const time = to[i] - from[i]
          if (!Number.isNaN(time)) took[trips++] = time
        }
        return spreadOf(took.subarray(0, trips))
      })
      this.spreadsFromMarks.set(latest, spreads)
    }
    return spreads
  }

  /**
   * When a tracked trip is likely to reach each stop of its line's stop order, in seconds after the departure
   * time, counted from its latest fix: the fix's time, and the median time from where the trip is to the stop
   * times its vehicle's pace. A stop the trip is past gets the fix's time.
   */
  estimatesFrom(fix: PastFix, pace: number): number[] {
    return this.countedFromFix(fix, pace, this.toStops)
  }

  /**
   * When a tracked trip is likely to depart each stop of its line's stop order but the first and the last, in
   * seconds after the departure time, counted from its latest fix as its stop times are. A stop the trip is
   * past gets the fix's time.
   */
  departedFrom(fix: PastFix, pace: number): number[] {
    return this.countedFromFix(fix, pace, this.toDepartedMarks)
  }

  /**
   * How long each past trip took through the 80 m of the stop at a position, from where it is reached to where it
   * is departed, in seconds. A trip that lacks either time has none, and a stop with no such mark has none.
   */
  waitsAt(position: number): number[] {
    const reached = this.times[this.markOf.reached[position]]
    const departed = this.times[this.markOf.departed[position]]
    if (!reached || !departed) return []
    const waits: number[] = []
    for (let i = 0; i < reached.length; i++) {
      const took = departed[i] - reached[i]
      if (!Number.isNaN(took)) waits.push(took)
    }
    return waits
  }

  /**
   * Median times after the departure time, counted from a tracked trip's fix instead: the fix's time, and the
   * median time from where the trip is to each times the pace. One the trip is past is the fix's time.
   */
  private countedFromFix(fix: PastFix, pace: number, medians: number[]): number[] {
    const here = this.at(fix.s)
    return medians.map((after) => fix.after + pace * Math.max(0, after - here))
  }

  /**
   * A trip's pairs against this profile: every two times of its stop passages that follow each other, among
   * the times it has. A time at a stop the line doesn't have is left out.
   */
  pairs(trip: Pick<PastTrip, 'time' | 'passages'>): Pair[] {
    // The trip's times in the order it passed their marks, each with the median time at its mark.
    const timed: { after: number; median: number }[] = []
    for (const { position, reached, departed } of trip.passages) {
      const reachedMark = this.marks[this.markOf.reached[position]]
      const departedMark = this.marks[this.markOf.departed[position]]
      if (reached !== undefined && reachedMark) timed.push({ after: reached, median: reachedMark.after })
      if (departed !== undefined && departedMark) timed.push({ after: departed, median: departedMark.after })
    }
    return timed.slice(1).map((later, i) => ({
      endedAt: trip.time.seconds + later.after,
      took: later.after - timed[i].after,
      median: later.median - timed[i].median,
    }))
  }

  /**
   * The median time a trip is `s` metres along its line's path, in seconds after the departure time, read
   * between the two marks around it. Before the first mark it is the first's time, and past the last the last's.
   */
  at(s: number): number {
    return readAlong(this.marks, s)
  }
}

/** Times in seconds after a departure time, as times of day, to the millisecond. */
const countedFrom = (departure: DateTime, times: number[]) =>
  times.map((after) => departure.plus(Math.round(after * 1000)))

/** How far some times are spread around their median. None of too few times. `times` is put in its order. */
function spreadOf(times: Float64Array): Spread | undefined {
  if (times.length < fewestForSpread) return undefined
  times.sort()
  const [p10, p50, p90] = [0.1, 0.5, 0.9].map((share) => percentileOfSorted(times, share))
  return { low: p50 - p10, high: p90 - p50 }
}

/**
 * The time at `s` metres along a path, between the two timed marks around it. `marks` are in their order, and
 * there is at least one.
 */
function readAlong(marks: TimedMark[], s: number): number {
  const next = marks.findIndex((mark) => mark.s >= s)
  if (next === 0) return marks[0].after
  if (next < 0) return marks.at(-1)!.after
  const [from, to] = [marks[next - 1], marks[next]]
  return from.after + ((s - from.s) / (to.s - from.s)) * (to.after - from.after)
}

/**
 * The profile of one departure on a service day, from the past tracked trips in `history`. None when no past
 * trip counts, and none when those that do have no time at a stop the line has.
 */
export function profileOf(
  history: PastTrip[],
  day: Pick<ServiceDay, 'date' | 'inSemester'>,
  departure: { line: Pick<Line, 'id' | 'places'>; time: Departure['time'] },
): Profile | undefined {
  const past = history.filter(
    (trip) =>
      trip.line === departure.line.id && trip.inSemester === day.inSemester && trip.serviceDay < day.date,
  )
  const since = daysBefore(day.date, lastDays)
  const lately = past.filter((trip) => trip.serviceDay >= since)
  const pool = lately.length >= fewest ? lately : past
  const apart = (trip: PastTrip) => Math.abs(trip.time.seconds - departure.time.seconds)
  const near = pool.filter((trip) => apart(trip) <= within)
  if (near.length >= fewest) return Profile.of(departure.line, near)
  // The stretch widens to the 8th nearest trip, and a pool of fewer counts whole.
  const widened = pool.map(apart).sort((a, b) => a - b)[fewest - 1] ?? Infinity
  return Profile.of(
    departure.line,
    pool.filter((trip) => apart(trip) <= widened),
  )
}
