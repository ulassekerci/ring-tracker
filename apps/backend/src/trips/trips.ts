import { distance } from '@turf/distance'
import type { DateTime } from 'luxon'
import type { Data, Departure, Line, ServiceDay, Stop } from '../data/load.ts'
import { Projection } from '../projection/projection.ts'
import type { Fix, Projected } from '../projection/projection.ts'
import type { BlindSpot, Listing, Observation } from '../record/record.ts'
import type { RecordRow } from '../record/service-day.ts'
import { Garage } from './garage.ts'
import { FirstStopWait, StopPassages } from './passages.ts'
import type { StopPassage } from './passages.ts'
import { roadsFrom, roadTaken } from './roads.ts'
import type { Road } from './roads.ts'

/** A vehicle within this of a first stop hasn't left it, in metres. */
export const atFirstStop = 150

/** A trip arrives at the first fix back within this of its line's first stop, in metres. */
const arrivedWithin = 200

/**
 * A trip is open for this long after its start at most, in minutes. A trip that never arrives while its
 * vehicle stays listed would otherwise keep the vehicle from starting for days.
 */
const openFor = 40

/** A lost trip resumes when its vehicle is listed again within this of its listing closing, in minutes. */
const resumeWithin = 15

/** A start confirms within this of its leave-event, in minutes. */
const confirmWithin = 25

/**
 * A departure no vehicle started is blind when a blind spot falls between this long before it and the end of
 * its window, in minutes. Upstream lists a vehicle about that long before the departure it expects it for.
 */
const blindFrom = 8

/** A departure a vehicle started, and so drives. */
export interface TrackedTrip {
  status: 'tracked'
  departure: Departure
  plate: string
  /** Its leave-event: the time of the fix that left the first stop. */
  startedAt: DateTime
  /**
   * When its start confirmed: the time of the first fix that has the vehicle past its line's 3rd stop. None
   * while it hasn't. The start stands from its leave-event all the same, until it is taken back.
   */
  confirmedAt?: DateTime
  /** How it ended. None while it is underway. */
  ended?: 'arrived' | 'lost'
  /** Its arrival. A lost trip has none. */
  finishedAt?: DateTime
  /** Its stop passages so far, in its line's stop order. */
  passages: StopPassage[]
  /** The fixes its projection has kept, from its leave-event on, in their order. */
  fixes: KeptFix[]
}

/**
 * A fix a trip's projection kept: its time, and the trip's progress along its line's path there, in metres. It
 * has its speed where its observation has one.
 */
export interface KeptFix {
  time: DateTime
  s: number
  /** In whole km/h, as upstream gives it. */
  speed?: number
}

/** A fix as a vehicle's observation gives it: with its speed, where it has one. */
type ObservedFix = Fix & Pick<KeptFix, 'speed'>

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

/**
 * Why a start was taken back: its vehicle was in the garage before it confirmed, it came back by the first
 * stop before it confirmed, or step 4 had it on another line's road.
 */
export type TakenBack = 'garage' | 'firstStop' | 'anotherRoad'

/** Who is told what becomes of the day's starts, as the rows make and unmake them. */
export interface TripsFollower {
  /** A vehicle started a departure. */
  started(trip: TrackedTrip): void
  /** A start was taken back. */
  takenBack(trip: TrackedTrip, why: TakenBack): void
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
  /** The trip's stop passages, as the fixes the projection kept time them. */
  passages: StopPassages
  /** Whether the vehicle has been further from the first stop than a trip arrives within. */
  beenAway: boolean
  /**
   * The roads away from the first stop that the vehicle's fixes are still read against. None where step 4
   * doesn't run, and once a fix has decided.
   */
  roads?: Road[]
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
  /** Its wait by a first stop, while that fix is by one. */
  wait?: FirstStopWait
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
  /** The roads those lines drive away from each of them, by stop id, where step 4 runs. */
  private readonly roads: Map<string, Road[] | undefined>
  private readonly vehicles = new Map<string, Vehicle>()
  /** The stays the day's fixes make. */
  private readonly garage: Garage
  private readonly blindSpots: BlindSpot[] = []
  /** The trip of each departure a vehicle started. */
  private readonly started = new Map<Departure, TrackedTrip>()
  private readonly follower?: TripsFollower

  /** `day` is a service day with a timetable. `follower` is told of the starts as the rows are taken. */
  constructor(data: Pick<Data, 'garage' | 'stops'>, day: ServiceDay, follower?: TripsFollower) {
    this.follower = follower
    const millis = (time: Departure['time']) => time.toLuxon(day.date).toMillis()
    this.departures = day.departures.map((departure) => ({
      departure,
      time: millis(departure.time),
      window: { from: millis(departure.window.from), to: millis(departure.window.to) },
    }))
    this.stops = data.stops
    this.garage = new Garage(data.garage)
    const lines = [...new Set(day.departures.map(({ line }) => line))]
    this.firstStops = [...new Set(lines.map((line) => line.firstStop))]
    this.roads = new Map(this.firstStops.map((stop) => [stop, roadsFrom(stop, lines)]))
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
    if (!across) vehicle.previous = vehicle.wait = undefined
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
  observed({ plate, polledAt, time, lat, lng, speed }: Observation): void {
    this.advance(polledAt)
    const vehicle = this.vehicle(plate)
    const fix: ObservedFix = { time, lat, lng, ...(speed !== undefined && { speed }) }
    // The first fix of a listing says whether the trip its vehicle lost goes on.
    if (vehicle.lost) {
      this.resume(vehicle, vehicle.lost, fix)
      vehicle.lost = undefined
    } else if (vehicle.underway) this.follow(vehicle, vehicle.underway, fix)
    const { previous, wait } = vehicle
    if (previous && wait) {
      // A wait takes the fix that ends it too: that one is a leave-event.
      wait.add(fix)
      if (this.metresFrom(wait.stop, fix) > atFirstStop) this.start(vehicle, wait, previous, fix)
    }
    vehicle.previous = fix
    vehicle.wait = this.waitFrom(wait, fix)
    this.garage.add(plate, fix)
  }

  /** Takes the record's next row. */
  take(row: RecordRow): void {
    if (row.kind === 'blindSpot') this.blindSpot(row.blindSpot)
    else if (row.kind === 'listed') this.listed(row.listing)
    else if (row.kind === 'observed') this.observed(row.observation)
    else this.unlisted(row.listing)
  }

  /**
   * The starts that stand at `time`, by their departures, each with its trip: the day's trips as they are
   * while the day goes on. A start stands from its leave-event, whether it has confirmed or not, until it is
   * taken back. Its trip is underway until it has ended.
   */
  standing(time: DateTime): ReadonlyMap<Departure, TrackedTrip> {
    this.advance(time)
    return this.started
  }

  /**
   * Whether a trip that started is over: it arrived, or it was lost and can't resume. One lost when its
   * listing closed may resume until its vehicle's next listing has its first fix, unless the vehicle is in the
   * garage first.
   */
  isOver(trip: TrackedTrip): boolean {
    if (!trip.ended) return false
    return trip.ended === 'arrived' || this.vehicles.get(trip.plate)?.lost?.underway.trip !== trip
  }

  /**
   * The day's departures in the order they depart, each with what the record made of it, for a day that is
   * over by `time`: its trips as they are stored. A start that never confirmed, and was never taken back, is
   * declined: it is no trip, and its departure is as one no vehicle started.
   */
  settled(time: DateTime): Trip[] {
    this.advance(time)
    return this.departures.map((timed) => {
      const trip = this.started.get(timed.departure)
      return trip?.confirmedAt ? trip : this.unstarted(timed)
    })
  }

  /** A departure no vehicle started. */
  private unstarted(timed: Timed): UntrackedTrip {
    return { status: this.isBlind(timed) ? 'blind' : 'ghostBus', departure: timed.departure }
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
   * garage, and has been from the stay's first fix: a trip it was on is lost, and one it had lost can't
   * resume. Either keeps no stop-passage time from after that fix. A start that hadn't confirmed before it is
   * taken back.
   */
  private advance(time: DateTime): void {
    for (const vehicle of this.vehicles.values()) {
      const underway = vehicle.underway ?? vehicle.lost?.underway
      const since = underway && this.garage.since(vehicle.plate, time)
      if (!underway || !since) continue
      const { confirmedAt } = underway.trip
      if (!confirmedAt || confirmedAt >= since) this.takeBack(vehicle, underway, 'garage')
      else {
        underway.trip.ended = 'lost'
        underway.passages.lostAt(since)
        underway.trip.fixes = underway.trip.fixes.filter((fix) => fix.time <= since)
      }
      vehicle.underway = vehicle.lost = undefined
    }
  }

  /**
   * Takes a start back: it was no trip, and its departure can be started again, by any vehicle. Its vehicle
   * is no longer on it.
   */
  private takeBack(vehicle: Vehicle, { trip }: Underway, why: TakenBack): void {
    this.started.delete(trip.departure)
    vehicle.underway = undefined
    this.follower?.takenBack(trip, why)
  }

  private vehicle(plate: string): Vehicle {
    let vehicle = this.vehicles.get(plate)
    if (!vehicle) this.vehicles.set(plate, (vehicle = { plate }))
    return vehicle
  }

  /**
   * A vehicle's wait by a first stop from a fix on, when `wait` was its wait before: that one while the fix is
   * by its stop, a new one from the fix when it is by another, and none when it is by no first stop.
   */
  private waitFrom(wait: FirstStopWait | undefined, fix: Fix): FirstStopWait | undefined {
    const stop = this.firstStops.find((stop) => this.metresFrom(stop, fix) <= atFirstStop)
    if (stop === undefined) return undefined
    if (stop === wait?.stop) return wait
    const opened = new FirstStopWait(stop, this.stops[stop]!)
    opened.add(fix)
    return opened
  }

  /**
   * The start rule at a leave-event: its first three steps, in order. The first one that rules a start out
   * ends it. The last two read the fixes that follow, from the leave-event's own on.
   */
  private start(vehicle: Vehicle, wait: FirstStopWait, previous: Fix, fix: ObservedFix): void {
    const { plate } = vehicle
    const firstStop = wait.stop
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
    const { departure } = nearest
    const passages = new StopPassages(departure.line, wait.departedAt)
    const trip: TrackedTrip = {
      status: 'tracked',
      departure,
      plate,
      startedAt: fix.time,
      passages: passages.timed,
      fixes: [],
    }
    this.started.set(departure, trip)
    this.follower?.started(trip)
    const projection = new Projection(departure.line, this.stops)
    const underway = { trip, projection, passages, beenAway: false, roads: this.roads.get(firstStop) }
    vehicle.underway = underway
    // The projection starts at the vehicle's last fix by the first stop.
    this.project(underway, previous)
    this.drive(vehicle, underway, fix, this.project(underway, fix).s)
  }

  /**
   * A trip's progress along its line's path at its vehicle's next fix. A fix the projection kept times the
   * stops the trip has passed since the kept fix before, and the trip keeps it once it has started.
   */
  private project({ trip, projection, passages }: Underway, fix: ObservedFix): Projected {
    const projected = projection.add(fix)
    if (projected.kept) {
      passages.add(fix.time, projected.s)
      const { time, speed } = fix
      if (time >= trip.startedAt) trip.fixes.push({ time, s: projected.s, ...(speed !== undefined && { speed }) })
    }
    return projected
  }

  /**
   * Takes the next fix of a trip that is underway. One that has its vehicle back by the first stop ends it:
   * the trip has arrived, or its start hadn't confirmed and is taken back.
   */
  private follow(vehicle: Vehicle, underway: Underway, fix: ObservedFix): void {
    const { trip } = underway
    const { s } = this.project(underway, fix)
    if (!this.isBack(underway, fix)) this.drive(vehicle, underway, fix, s)
    else if (!trip.confirmedAt) this.takeBack(vehicle, underway, 'firstStop')
    else {
      trip.ended = 'arrived'
      trip.finishedAt = fix.time
      underway.passages.arrive(fix.time)
      vehicle.underway = undefined
    }
  }

  /**
   * Takes a fix that has a trip's vehicle on its way, with its progress `s` along the line's path there. The
   * last two steps of the start rule read it.
   */
  private drive(vehicle: Vehicle, underway: Underway, fix: Fix, s: number): void {
    const { trip } = underway
    const { line } = trip.departure
    if (this.metresFrom(line.firstStop, fix) > arrivedWithin) underway.beenAway = true
    // 4. The road the vehicle takes may reject the start. That comes whenever it comes, long after the start
    // has confirmed.
    if (this.onAnotherRoad(underway, fix)) {
      this.takeBack(vehicle, underway, 'anotherRoad')
      return
    }
    // 5. The start confirms at a fix that has the vehicle past its line's 3rd stop. None is needed at the stop.
    const inTime = fix.time.diff(trip.startedAt).as('minutes') <= confirmWithin
    if (!trip.confirmedAt && inTime && s >= line.places[2]) trip.confirmedAt = fix.time
  }

  /**
   * Step 4 of the start rule at one fix: whether it rejects the start. The first fix on one line's road alone
   * decides, and rejects when the line is another. No fix after it is read.
   */
  private onAnotherRoad(underway: Underway, fix: Fix): boolean {
    const taken = underway.roads && roadTaken(underway.roads, fix)
    if (!taken) return false
    underway.roads = undefined
    return taken.line !== underway.trip.departure.line
  }

  /**
   * Resumes a lost trip at the first fix of its vehicle's next listing, when that listing opened in time and
   * the fix is ahead on its line's path and before arriving. Otherwise the trip stays lost. Step 4 reads a fix
   * that is off the line's path all the same: that is where another line's road shows.
   */
  private resume(vehicle: Vehicle, { underway, at }: Lost, fix: ObservedFix): void {
    if (vehicle.listedAt!.diff(at).as('minutes') > resumeWithin) return
    if (this.isBack(underway, fix)) {
      // A vehicle back by the first stop has arrived, unseen. One whose start hadn't confirmed never drove it.
      if (!underway.trip.confirmedAt) this.takeBack(vehicle, underway, 'firstStop')
      return
    }
    const { s, kept } = this.project(underway, fix)
    if (kept) {
      underway.trip.ended = undefined
      vehicle.underway = underway
      this.drive(vehicle, underway, fix, s)
    } else if (this.onAnotherRoad(underway, fix)) this.takeBack(vehicle, underway, 'anotherRoad')
  }

  /**
   * Whether a fix has a trip's vehicle back by its line's first stop: within where a trip arrives, once it
   * has been further than that, and at the stop itself before.
   */
  private isBack({ trip, beenAway }: Underway, fix: Fix): boolean {
    return this.metresFrom(trip.departure.line.firstStop, fix) <= (beenAway ? arrivedWithin : atFirstStop)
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
  return time.diff(trip.startedAt).as('minutes') <= openFor
}
