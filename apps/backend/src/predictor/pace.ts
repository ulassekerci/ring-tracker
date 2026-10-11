import { daysBefore } from '../data/load.ts'
import type { Pair, PastTrip, Profile } from './profile.ts'

/** A pair took at most this many times its profile time, and at least one in this many of it. */
const clip = 3

/** A pair counts half as much for each this long since its later time, in seconds. */
const halvesIn = 30 * 60

/** The pace is drawn this far towards its prior, in seconds of profile time. */
const towardsPrior = 10 * 60

/** The prior reads the vehicle's trips of this many service days before the trip's. */
export const priorDays = 7

/** Of those, the pairs whose later time is within this of the departure's service time, in seconds. */
const priorWithin = 60 * 60

/** The prior is drawn this far towards 1, in seconds of profile time. */
const towardsOne = 30 * 60

/** The pace applies once this much profile time has been read, that service day or in the days before, in seconds. */
const appliesFrom = 5 * 60

/** A tracked trip as the pace reads it: with its pairs against its own profile. A trip with no profile has none. */
export interface Driven {
  trip: PastTrip
  pairs: Pair[]
}

/** A tracked trip as the pace reads it, from the trip's own profile. */
export const drivenOf = (trip: PastTrip, profile: Profile | undefined): Driven => ({
  trip,
  pairs: profile?.pairs(trip) ?? [],
})

/**
 * Which trips the prior of a trip's pace reads, of any: those of the trip's vehicle on its line, on the 7 service
 * days before its own.
 */
export function priorReads({
  plate,
  line,
  serviceDay,
}: Pick<PastTrip, 'plate' | 'line' | 'serviceDay'>): (other: PastTrip) => boolean {
  const since = daysBefore(serviceDay, priorDays)
  return (other) =>
    other.plate === plate && other.line === line && other.serviceDay >= since && other.serviceDay < serviceDay
}

/**
 * How fast a vehicle is driving one trip against the profile: how many times the profile's time it takes. It
 * stretches what is left of the trip's profile.
 *
 * It reads the trip's pairs so far and those of the vehicle's earlier trips that service day, on any line, and
 * is drawn towards its prior: the vehicle's pace on this line over the 7 service days before.
 */
export class Pace {
  /** The trip's departure time, as a service time in seconds. */
  private readonly departure: number
  /** What it reads of the trip's service day, in the order of their later times. */
  private readonly pairs: Pair[]
  /** The vehicle's pace on the trip's line over the service days before. */
  private readonly prior: number
  /** How much profile time the prior read, in seconds. */
  private readonly readBefore: number

  /**
   * `trip` is the trip, with its pairs so far or with all of them: one counts from its later time on. `others`
   * are any other trips, and the vehicle's own are picked from them.
   */
  constructor({ trip, pairs }: Driven, others: Driven[]) {
    this.departure = trip.time.seconds
    const ofVehicle = others.filter((other) => other.trip.plate === trip.plate && other.trip !== trip)
    const thatDay = ofVehicle.filter((other) => other.trip.serviceDay === trip.serviceDay)
    this.pairs = [...pairs, ...thatDay.flatMap((other) => other.pairs)].sort((a, b) => a.endedAt - b.endedAt)

    const readsBefore = priorReads(trip)
    let took = 0
    let median = 0
    for (const other of ofVehicle) {
      if (!readsBefore(other.trip)) continue
      for (const pair of other.pairs) {
        if (Math.abs(pair.endedAt - this.departure) > priorWithin) continue
        took += clipped(pair)
        median += pair.median
      }
    }
    this.prior = (took + towardsOne) / (median + towardsOne)
    this.readBefore = median
  }

  /** The pace this many seconds after the trip's departure time. It is 1 until enough has been read. */
  at(after: number): number {
    const time = this.departure + after
    let took = 0
    let median = 0
    let read = 0
    for (const pair of this.pairs) {
      if (pair.endedAt > time) break
      const weight = 2 ** (-(time - pair.endedAt) / halvesIn)
      took += weight * clipped(pair)
      median += weight * pair.median
      read += pair.median
    }
    if (read < appliesFrom && this.readBefore < appliesFrom) return 1
    return (took + towardsPrior * this.prior) / (median + towardsPrior)
  }
}

/** How long a pair took, clipped against its profile time. */
const clipped = ({ took, median }: Pair) => Math.min(Math.max(took, median / clip), median * clip)
