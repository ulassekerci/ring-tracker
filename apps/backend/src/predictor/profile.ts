import type { DateTime } from 'luxon'
import { daysBefore } from '../data/load.ts'
import type { Departure, Line, ServiceDay, ServiceTime } from '../data/load.ts'
import { around } from '../trips/passages.ts'
import { percentile } from './percentile.ts'

/** A past tracked trip, as the predictor learns from it. */
export interface PastTrip {
  /** Its line's id. */
  line: string
  serviceDay: string
  /** Whether its service day is in semester. */
  inSemester: boolean
  /** Its departure time. */
  time: ServiceTime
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

/** A profile learns from the trips of the service days up to this many days before its departure's. */
const lastDays = 182

/** The fewest trips those days, and the stretch around the departure time, are taken with. */
const fewest = 8

/** The trips that count departed within this of the departure's service time, in seconds. */
const within = 30 * 60

/** A place along a line's path where one time of a stop passage is taken. */
interface Mark {
  position: number
  gives: 'reached' | 'departed'
  /** How far along the path it is, in metres. */
  s: number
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
  /** The median time to each stop of the line's stop order, in seconds after the departure time. */
  private readonly toStops: number[]

  private constructor(trips: PastTrip[], marks: TimedMark[], toStops: number[]) {
    this.trips = trips
    this.marks = marks
    this.toStops = toStops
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
    // Where each stop's two marks are in that order, by the stop's position.
    const reachedAt: number[] = []
    const departedAt: number[] = []
    marks.forEach((mark, i) => ((mark.gives === 'reached' ? reachedAt : departedAt)[mark.position] = i))
    // The trips' times at each mark. A passage at a position the line doesn't have gives none.
    const times: number[][] = marks.map(() => [])
    for (const trip of trips) {
      for (const { position, reached, departed } of trip.passages) {
        if (reached !== undefined) times[reachedAt[position]]?.push(reached)
        if (departed !== undefined) times[departedAt[position]]?.push(departed)
      }
    }
    const timed = marks.flatMap((mark, i): TimedMark[] =>
      times[i].length > 0 ? [{ ...mark, after: percentile(times[i], 0.5) }] : [],
    )
    if (timed.length === 0) return undefined
    // A mark no trip has a time at is read between the ones around it, and none is before the one before it:
    // two marks' medians can be of different trips.
    let latest = -Infinity
    const filled = marks.map((mark) => {
      latest = Math.max(latest, readAlong(timed, mark.s))
      return { ...mark, after: latest }
    })
    const toStops = line.places.map(
      (_, position) => filled[position === 0 ? departedAt[0] : reachedAt[position]].after,
    )
    return new Profile(trips, filled, toStops)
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
   * time and the median time to the stop.
   */
  estimates(departure: DateTime): DateTime[] {
    return this.toStops.map((after) => departure.plus(Math.round(after * 1000)))
  }

  /**
   * The median time a trip is `s` metres along its line's path, in seconds after the departure time, read
   * between the two marks around it. Before the first mark it is the first's time, and past the last the last's.
   */
  at(s: number): number {
    return readAlong(this.marks, s)
  }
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
