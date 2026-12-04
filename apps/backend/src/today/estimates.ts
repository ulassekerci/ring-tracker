import type { Departure, Line, ServiceDay } from '../data/load.ts'
import { drivenOf, Pace } from '../predictor/pace.ts'
import type { Driven } from '../predictor/pace.ts'
import type { Predictor } from '../predictor/predictor.ts'
import type { PastPassage, PastTrip, Profile } from '../predictor/profile.ts'
import { horizonOf, rangeOf } from '../predictor/range.ts'
import type { Range } from '../predictor/range.ts'
import { trackedEstimates } from '../predictor/tracked.ts'
import { afterWaiting } from '../predictor/waiting.ts'
import type { KeptFix, TrackedTrip } from '../trips/trips.ts'
import type { Starts } from './starts.ts'

/** A tracked trip's arrival estimates as the backend serves them: those counted from its latest fix. */
export interface LatestEstimates {
  /**
   * When the trip is likely to reach each stop of its line's stop order, in seconds after its departure time. A
   * stop it is past has the fix's time.
   */
  stopTimes: number[]
  /**
   * When the trip is likely to depart each stop of its line's stop order but the first and the last, on the same
   * clock, counted the same way. A stop it is past has the fix's time.
   */
  departedTimes: number[]
  /**
   * The range at each of those stops, on the same clock, as it is at the fix. None at a stop that isn't ahead of
   * the trip's latest known stop passage, and none where too few past trips have a time.
   */
  ranges: (Range | undefined)[]
}

/**
 * A trip's latest fix, which its estimates count from. A trip has none yet when its projection didn't keep the
 * fix that left the first stop: it counts from that stop, when it started.
 */
export const latestFix = (trip: TrackedTrip): KeptFix => trip.fixes.at(-1) ?? { time: trip.startedAt, s: 0 }

/** A vehicle on a line, as what it drove there on the service days before is kept by. */
const vehicleOnLine = (plate: string, line: Pick<Line, 'id'>) => `${plate} ${line.id}`

/**
 * The arrival estimates of one service day's tracked trips, on the lines whose estimates show that day. Each
 * trip's are made once per fix, from its latest one, with the code the replay scores: a trip's profile, its
 * vehicle's pace and its stop passages are read as the replay reads a past trip's at the same fix.
 */
export class Estimates {
  private readonly predictor: Predictor
  private readonly day: ServiceDay
  /** The profiles of the departures whose trips have estimates: one is held only that long. */
  private readonly profiles = new Map<Departure, Profile | undefined>()
  /** What each trip's latest fix was when its estimates were last made, and those estimates. */
  private readonly lastMade = new WeakMap<TrackedTrip, { latest?: KeptFix; estimates?: LatestEstimates }>()
  /** What each vehicle drove on a line over the service days before, by `vehicleOnLine`: made when first read. */
  private readonly before = new Map<string, Driven[]>()
  /** The pairs of a trip that isn't on the map, with how many times its stop passages had when they were made. */
  private readonly pairs = new WeakMap<TrackedTrip, { times: number; driven: Driven }>()

  constructor(predictor: Predictor, day: ServiceDay) {
    this.predictor = predictor
    this.day = day
  }

  /**
   * The estimates of the trips on the map, by trip: of each tracked trip on a line whose estimates show, and
   * of each ghost bus that lost its tracking, whose are those of its last fix. Such a ghost bus has them on a
   * line whose estimates don't show too, where only when it is finished is read from them. A trip whose
   * departure has no profile has none.
   */
  of(starts: Starts): ReadonlyMap<TrackedTrip, LatestEstimates> {
    const made = [...starts.values()].flatMap(({ trip, onTheMap }) => {
      const shows = this.predictor.showsEstimates(trip.departure.line, this.day)
      return onTheMap === 'ghostBus' || (onTheMap === 'tracked' && shows) ? [trip] : []
    })
    for (const departure of [...this.profiles.keys()]) {
      if (!made.some((trip) => trip.departure === departure)) this.profiles.delete(departure)
    }
    const estimates = new Map<TrackedTrip, LatestEstimates>()
    for (const trip of made) {
      const latest = trip.fixes.at(-1)
      let last = this.lastMade.get(trip)
      if (!last || last.latest !== latest) {
        this.lastMade.set(trip, (last = { latest, estimates: this.estimate(trip, starts) }))
      }
      if (last.estimates) estimates.set(trip, last.estimates)
    }
    return estimates
  }

  /** One trip's estimates, counted from its latest fix. `starts` holds its vehicle's other trips of the day. */
  private estimate(trip: TrackedTrip, starts: Starts): LatestEstimates | undefined {
    const factors = this.predictor.trackedFactors(trip.departure.line, this.day)
    if (!factors) return undefined
    const profile = this.profileOf(trip.departure)
    if (!profile) return undefined
    const driven = this.driven(trip, profile)
    // A start that hasn't confirmed is no trip yet, and the replay reads none it was never stored as.
    const others = [...starts.values()].flatMap(({ trip: other }) =>
      other !== trip && other.plate === trip.plate && other.confirmedAt ? [this.drivenToday(other)] : [],
    )
    const pace = new Pace(driven, [...others, ...this.drivenDaysBefore(trip)])
    const fix = latestFix(trip)
    const after = this.clockOf(trip.departure)(fix.time)
    const from = { after, s: fix.s, speed: fix.speed }
    const counted = trackedEstimates(profile, pace, driven.trip.passages, from)
    const ranges = counted.spreads.map((spread, position) => {
      const estimate = counted.stopTimes[position]
      if (!spread) return undefined
      // The factors are those of the horizon the estimate puts the stop in, counted from the fix.
      const scaled = factors[horizonOf(estimate - after)]
      return rangeOf({ estimate, spread, factors: scaled, pace: counted.pace, now: after })
    })
    const departedTimes = profile.departedFrom(from, counted.pace)
    // A fix that shows the bus waiting at a stop moves them from there on: the replay never does.
    const { places } = trip.departure.line
    const { stopTimes } = counted
    return afterWaiting(profile, places, driven.trip.passages, from, { stopTimes, departedTimes, ranges })
  }

  /** What a trip's vehicle drove on its line over the service days before: what its pace's prior reads. */
  private drivenDaysBefore({ plate, departure: { line } }: TrackedTrip): Driven[] {
    const key = vehicleOnLine(plate, line)
    let before = this.before.get(key)
    if (!before) this.before.set(key, (before = this.predictor.drivenBefore(plate, line, this.day.date)))
    return before
  }

  /** Another trip of today as the pace reads it, made once for the stop passages it has. */
  private drivenToday(trip: TrackedTrip): Driven {
    const times = trip.passages.reduce((sum, passage) => sum + +!!passage.reachedAt + +!!passage.departedAt, 0)
    let kept = this.pairs.get(trip)
    if (kept?.times !== times) {
      // Its profile isn't held: it is made for this alone.
      const profile = this.predictor.profileOf(this.day, trip.departure)
      this.pairs.set(trip, (kept = { times, driven: this.driven(trip, profile) }))
    }
    return kept.driven
  }

  /** The profile of a departure whose trip has estimates. */
  private profileOf(departure: Departure): Profile | undefined {
    if (!this.profiles.has(departure)) this.profiles.set(departure, this.predictor.profileOf(this.day, departure))
    return this.profiles.get(departure)
  }

  /** A trip of today as the pace reads it: as a past trip, with its pairs so far against its profile. */
  private driven(trip: TrackedTrip, profile: Profile | undefined): Driven {
    const { departure, plate } = trip
    const clock = this.clockOf(departure)
    const passages = trip.passages.map(({ position, reachedAt, departedAt }): PastPassage => ({
      position,
      ...(reachedAt && { reached: clock(reachedAt) }),
      ...(departedAt && { departed: clock(departedAt) }),
    }))
    const past: PastTrip = {
      line: departure.line.id,
      serviceDay: this.day.date,
      inSemester: this.day.inSemester,
      time: departure.time,
      plate,
      passages,
    }
    return drivenOf(past, profile)
  }

  /**
   * A departure's clock: how long after the departure's time a time is, in seconds. The departure's time on the
   * day is worked out once for all the times a trip has.
   */
  private clockOf(departure: Departure): (time: KeptFix['time']) => number {
    const departs = departure.time.toLuxon(this.day.date).toMillis()
    return (time) => (time.toMillis() - departs) / 1000
  }
}
