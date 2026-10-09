import { distance } from '@turf/distance'
import type { DateTime } from 'luxon'
import type { Data, Departure, Line, ServiceDay, Stop } from '../data/load.ts'
import { Projection } from '../projection/projection.ts'
import type { Fix } from '../projection/projection.ts'
import type { BlindSpot, Listing, Observation } from '../record/record.ts'
import { Garage } from './garage.ts'

/** A vehicle within this of a first stop hasn't left it, in metres. */
const atFirstStop = 150

/** A trip arrives at the first fix back within this of its line's first stop, in metres. */
const arrivedWithin = 200

/**
 * A trip is open for this long after its start at most, in minutes. A trip that never arrives while its
 * vehicle stays listed would otherwise keep the vehicle from starting for days.
 */
const openFor = 40

/** A lost trip resumes when its vehicle is listed again within this of its listing closing, in minutes. */
const resumeWithin = 15

/**
 * A departure no vehicle started is blind when a blind spot falls between this long before it and the end of
 * its window, in minutes. Upstream lists a vehicle about that long before the departure it expects it for.
 */
const blindFrom = 8

/**
 * Lacivert Ring, by its id. Its starts open no trip: its path lies on Mor's, so the road a vehicle takes from
 * `doguYurtlar` can't tell its start from a Sarı-Kırmızı trip passing through.
 */
const lacivert = 'blue'

/** A departure a vehicle started, and so drives. */
export interface TrackedTrip {
  status: 'tracked'
  departure: Departure
  plate: string
  /** Its leave-event: the time of the fix that left the first stop. */
  startedAt: DateTime
  /** How it ended. None while it is underway. */
  ended?: 'arrived' | 'lost'
  /** Its arrival. A lost trip has none. */
  finishedAt?: DateTime
}

/** A departure no vehicle started: a ghost bus, or blind where the record can't speak for it. */
export interface UntrackedTrip {
  status: 'ghostBus' | 'blind'
  departure: Departure
}

export type Trip = TrackedTrip | UntrackedTrip

/** A leave-event the start rule refused, because the windows of more than one line held it. */
export interface RefusedLeaveEvent {
  plate: string
  time: DateTime
  /** The first stop it was at, by its id. */
  firstStop: string
  /** The lines whose windows held it. */
  lines: Line[]
}

/** A departure, with its times as numbers. */
interface Timed {
  departure: Departure
  time: number
  window: { from: number; to: number }
}

/** A trip that hasn't ended, as the rules follow it. */
interface Underway {
  trip: TrackedTrip
  /** The vehicle's progress along the line's path. */
  projection: Projection
  /** Whether the vehicle has been further from the first stop than a trip arrives within. */
  beenAway: boolean
}

/** A trip that was lost when its vehicle's listing closed, and resumes if the vehicle is listed again in time. */
interface Lost {
  underway: Underway
  /** When the listing closed. */
  at: DateTime
}

/** What the rules hold of one vehicle. */
interface Vehicle {
  plate: string
  /** When its listing opened. */
  listedAt?: DateTime
  /** When its listing closed. None while it is listed. */
  unlistedAt?: DateTime
  /**
   * Its last fix in its listing. None before the listing's first, unless a blind spot closed the listing
   * before: then it is the last fix of that one.
   */
  previous?: Fix
  /** Its trip that hasn't ended. */
  underway?: Underway
  /** Its trip that may resume. */
  lost?: Lost
}

/**
 * One service day's trips, as the record's rows make them. It takes the rows in time order, one at a time,
 * and never looks ahead: after each row it holds what the record says so far.
 */
export class Trips {
  /** The leave-events the start rule refused, in time order. The loader's check should leave none. */
  readonly refused: RefusedLeaveEvent[] = []
  /** The day's departures, in the order they depart. */
  private readonly departures: Timed[]
  private readonly stops: Record<string, Stop>
  /** The first stops of the lines that have a departure on the day, by stop id. */
  private readonly firstStops: string[]
  private readonly vehicles = new Map<string, Vehicle>()
  /** The stays the day's fixes make. */
  private readonly garage: Garage
  private readonly blindSpots: BlindSpot[] = []
  /** The trip of each departure a vehicle started. */
  private readonly started = new Map<Departure, TrackedTrip>()

  /** `day` is a service day with a timetable. */
  constructor(data: Pick<Data, 'garage' | 'stops'>, day: ServiceDay) {
    const millis = (time: Departure['time']) => time.toLuxon(day.date).toMillis()
    this.departures = day.departures.map((departure) => ({
      departure,
      time: millis(departure.time),
      window: { from: millis(departure.window.from), to: millis(departure.window.to) },
    }))
    this.stops = data.stops
    this.garage = new Garage(data.garage)
    this.firstStops = [...new Set(day.departures.map(({ line }) => line.firstStop))]
  }

  /**
   * A blind spot, which the record holds from its end on. It comes after the listings it closed have closed
   * and before the ones that open at its end.
   */
  blindSpot(blindSpot: BlindSpot): void {
    this.blindSpots.push(blindSpot)
  }

  /**
   * A listing opens. When a blind spot closed the vehicle's listing before, its last fix of that one stays
   * the fix its next is paired with, so a start inside the blind spot counts.
   */
  listed({ plate, listedAt }: Listing): void {
    this.advance(listedAt)
    const vehicle = this.vehicle(plate)
    const across = this.blindSpots.some(({ startedAt }) => vehicle.unlistedAt?.equals(startedAt))
    if (!across) vehicle.previous = undefined
    vehicle.listedAt = listedAt
    vehicle.unlistedAt = undefined
  }

  /** A listing closes. A trip its vehicle was on is lost, and may resume. */
  unlisted({ plate, unlistedAt }: Listing): void {
    if (!unlistedAt) return
    const vehicle = this.vehicle(plate)
    vehicle.unlistedAt = unlistedAt
    const { underway } = vehicle
    if (!underway) return
    underway.trip.ended = 'lost'
    vehicle.lost = { underway, at: unlistedAt }
    vehicle.underway = undefined
  }

  /** A vehicle's new fix. */
  observed({ plate, polledAt, time, lat, lng }: Observation): void {
    this.advance(polledAt)
    const vehicle = this.vehicle(plate)
    const fix = { time, lat, lng }
    // The first fix of a listing says whether the trip its vehicle lost goes on.
    if (vehicle.lost) {
      this.resume(vehicle, vehicle.lost, fix)
      vehicle.lost = undefined
    } else if (vehicle.underway) this.follow(vehicle, vehicle.underway, fix)
    const { previous } = vehicle
    const firstStop = previous && this.firstStopLeft(previous, fix)
    if (previous && firstStop) this.start(vehicle, firstStop, previous, fix)
    vehicle.previous = fix
    this.garage.add(plate, fix)
  }

  /** The day's departures in the order they depart, each with what the record says of it by `time`. */
  trips(time: DateTime): Trip[] {
    this.advance(time)
    return this.departures.map((timed) => {
      const { departure } = timed
      return this.started.get(departure) ?? { status: this.isBlind(timed) ? 'blind' : 'ghostBus', departure }
    })
  }

  /** Whether a blind spot falls where a vehicle driving a departure would have been listed and started it. */
  private isBlind({ time, window }: Timed): boolean {
    const from = time - blindFrom * 60_000
    return this.blindSpots.some(
      ({ startedAt, endedAt }) => startedAt.toMillis() < window.to && endedAt.toMillis() > from,
    )
  }

  /**
   * Moves the day on to `time`. A vehicle whose stay in the garage has lasted long enough by then is in the
   * garage: a trip it was on is lost, and one it had lost can't resume.
   */
  private advance(time: DateTime): void {
    for (const vehicle of this.vehicles.values()) {
      if (!(vehicle.underway || vehicle.lost) || !this.garage.holds(vehicle.plate, time)) continue
      if (vehicle.underway) vehicle.underway.trip.ended = 'lost'
      vehicle.underway = vehicle.lost = undefined
    }
  }

  private vehicle(plate: string): Vehicle {
    let vehicle = this.vehicles.get(plate)
    if (!vehicle) this.vehicles.set(plate, (vehicle = { plate }))
    return vehicle
  }

  /** The first stop a leave-event is at: the one `previous` was by and `fix` has left. None when it is none. */
  private firstStopLeft(previous: Fix, fix: Fix): string | undefined {
    return this.firstStops.find(
      (stop) => this.metresFrom(stop, previous) <= atFirstStop && this.metresFrom(stop, fix) > atFirstStop,
    )
  }

  /**
   * The start rule at a leave-event. Its steps run in order, and the first one that rules a start out ends
   * it.
   */
  private start(vehicle: Vehicle, firstStop: string, previous: Fix, fix: Fix): void {
    const { plate } = vehicle
    const time = fix.time.toMillis()
    // 1. The candidates: the departures from this first stop that have no start.
    const candidates = this.departures.filter(
      ({ departure }) => departure.line.firstStop === firstStop && !this.started.has(departure),
    )
    // 2. Those whose window holds the leave-event. There is no fallback when none does.
    const holding = candidates.filter(({ window }) => window.from <= time && time <= window.to)
    const lines = [...new Set(holding.map(({ departure }) => departure.line))]
    if (lines.length > 1) {
      this.refused.push({ plate, time: fix.time, firstStop, lines })
      return
    }
    // The nearest departure time, and the earlier one on a tie: they are in the order they depart.
    let nearest: Timed | undefined
    for (const candidate of holding) {
      if (!nearest || Math.abs(candidate.time - time) < Math.abs(nearest.time - time)) nearest = candidate
    }
    if (!nearest) return
    // 3. A vehicle with an open trip can't start another: this is that trip passing through.
    if (vehicle.underway && isOpen(vehicle.underway.trip, fix.time)) return

    // A vehicle drives one trip at a time. The one it was on never arrived.
    if (vehicle.underway) vehicle.underway.trip.ended = 'lost'
    const trip: TrackedTrip = { status: 'tracked', departure: nearest.departure, plate, startedAt: fix.time }
    this.started.set(nearest.departure, trip)
    // The projection starts at the vehicle's last fix by the first stop.
    const projection = new Projection(nearest.departure.line, this.stops)
    projection.add(previous)
    projection.add(fix)
    vehicle.underway = { trip, projection, beenAway: this.metresFrom(firstStop, fix) > arrivedWithin }
  }

  /** Takes the next fix of a trip that is underway. */
  private follow(vehicle: Vehicle, underway: Underway, fix: Fix): void {
    underway.projection.add(fix)
    if (!this.isBack(underway, fix)) underway.beenAway = true
    else if (underway.beenAway) {
      underway.trip.ended = 'arrived'
      underway.trip.finishedAt = fix.time
      vehicle.underway = undefined
    }
  }

  /**
   * Resumes a lost trip at the first fix of its vehicle's next listing, when that listing opened in time and
   * the fix is ahead on its line's path and before arriving. Otherwise the trip stays lost.
   */
  private resume(vehicle: Vehicle, { underway, at }: Lost, fix: Fix): void {
    if (vehicle.listedAt!.diff(at).as('minutes') > resumeWithin) return
    // A vehicle back by the first stop has arrived, unseen.
    if (underway.beenAway && this.isBack(underway, fix)) return
    if (!underway.projection.add(fix).kept) return
    underway.trip.ended = undefined
    vehicle.underway = underway
    if (!this.isBack(underway, fix)) underway.beenAway = true
  }

  /** Whether a fix is within where a trip arrives: by its line's first stop. */
  private isBack({ trip }: Underway, fix: Fix): boolean {
    return this.metresFrom(trip.departure.line.firstStop, fix) <= arrivedWithin
  }

  private metresFrom(stop: string, fix: Fix): number {
    const { lat, lng } = this.stops[stop]!
    return distance([lng, lat], [fix.lng, fix.lat], { units: 'meters' })
  }
}

/**
 * Whether a trip that is underway is open at `time`, and so keeps its vehicle from starting another
 * departure. The 40 min decide this alone: they never end a trip.
 */
function isOpen(trip: TrackedTrip, time: DateTime): boolean {
  return trip.departure.line.id !== lacivert && time.diff(trip.startedAt).as('minutes') <= openFor
}
