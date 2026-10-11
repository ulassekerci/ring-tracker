import { distance } from '@turf/distance'
import type { DateTime } from 'luxon'
import type { Data, Departure, ServiceDay, Stop } from '../data/load.ts'
import type { Listing, Observation } from '../record/record.ts'
import type { RecordRow } from '../record/service-day.ts'
import type { TakenBack, TrackedTrip, TripsFollower } from '../trips/trips.ts'

/**
 * An expected vehicle that hasn't started its departure loses it this long after the departure time, in
 * minutes, and a departure is due for this long at most. One number for every line, which only the user
 * changes.
 */
const lostAfter = 3

/** A listing makes its vehicle expected for the departure due up to this long after it opened, in minutes. */
const assignedWithin = 9

/** Of two departures due that soon, a listing assigns the one due closest to this long after it opened, in minutes. */
const assignedNearest = 8

/** A departure, with its time and the close of its window as numbers. */
interface Timed {
  departure: Departure
  time: number
  closes: number
}

/**
 * How long a trip of a departure takes from its start to its arrival, in seconds, as the line's past trips
 * have it. None when no past trip says.
 */
export type TripDuration = (departure: Departure) => number | undefined

/** What the rules hold of one vehicle. */
interface Vehicle {
  /** The departure it is expected for. */
  expected?: Departure
  /** The departure it lost. None once it has been listed anew. */
  lost?: Departure
  /**
   * The departures its listing may have assigned it, due at the same time: its next fix says whose first stop
   * it is nearest.
   */
  undecided?: Departure[]
  /** The trip it is on: the one it started, until that arrives or is lost in the garage. */
  trip?: TrackedTrip
  /** What the rules held of it before it started that trip, which it is given back if the start is taken back. */
  before?: Vehicle
  /** Whether upstream unlisted it on that trip, and hasn't listed it since. */
  unlisted?: boolean
  /**
   * What a listing that opened during that trip would have it expected for. The listing's first fix says
   * whether the trip goes on, and so whether the listing assigns anything.
   */
  toAssign?: Assigned
  /**
   * Whether it is back from a trip that arrived, and hasn't had its departure fixed since: each of its fixes
   * then says anew what it is expected for.
   */
  choosing?: boolean
}

/** What a listing assigns its vehicle: one departure, several due at the same time for a fix to decide, or nothing. */
type Assigned = Pick<Vehicle, 'expected' | 'undecided'>

/**
 * One service day's expected vehicles, as the record's rows and the trips they make have them. It takes the
 * rows after the trip rules have, and follows the starts those make. A vehicle is expected for one departure
 * at most, and a departure can have several.
 *
 * A listing says what its vehicle is expected for until the vehicle starts a trip. On a trip it is expected
 * for the departure of its line it should be back for, and once back for the first departure from the first
 * stop it is nearest.
 *
 * A vehicle that hasn't started its departure 3 min after the departure time has lost it. The rows don't say
 * so, the time asked of does: what is held is as the rows alone leave it. So the clock may run ahead of the
 * rows, as it does in a backend that has been up all day, and a row read late is taken as it is in time order.
 */
export class Expected implements TripsFollower {
  /** The day's departures, in the order they depart. */
  private readonly departures: Timed[]
  /** Their times, by departure. */
  private readonly times: Map<Departure, number>
  private readonly stops: Record<string, Stop>
  /** The first stops of the lines that have a departure on the day, by stop id. */
  private readonly firstStops: string[]
  private readonly tripDuration: TripDuration
  private readonly vehicles = new Map<string, Vehicle>()
  /** The plate of the vehicle whose start stands on each departure that has one. */
  private readonly starts = new Map<Departure, string>()

  /** `day` is a service day with a timetable, or one with none, which has no departure to expect a vehicle for. */
  constructor(data: Pick<Data, 'stops'>, day: ServiceDay, tripDuration: TripDuration) {
    this.stops = data.stops
    this.tripDuration = tripDuration
    const millis = (time: Departure['time']) => time.toLuxon(day.date).toMillis()
    this.departures = day.departures.map((departure) => ({
      departure,
      time: millis(departure.time),
      closes: millis(departure.window.to),
    }))
    this.times = new Map(this.departures.map(({ departure, time }) => [departure, time]))
    this.firstStops = [...new Set(day.departures.map(({ line }) => line.firstStop))]
  }

  /** Takes the record's next row, after the trip rules have taken it. */
  take(row: RecordRow): void {
    if (row.kind === 'listed') this.listed(row.listing)
    else if (row.kind === 'observed') this.observed(row.observation)
    else if (row.kind === 'unlisted') this.unlisted(row.listing)
  }

  /** The departure a vehicle is expected for at `time` and hasn't started. */
  waitingFor(plate: string, time: DateTime): Departure | undefined {
    const vehicle = this.vehicles.get(plate)
    const expected = vehicle && !this.outOfTime(vehicle, time.toMillis()) ? vehicle.expected : undefined
    return expected && this.starts.get(expected) !== plate ? expected : undefined
  }

  /** The departure a vehicle has lost by `time` and hasn't started since. */
  lostBy(plate: string, time: DateTime): Departure | undefined {
    const vehicle = this.vehicles.get(plate)
    const lost = vehicle && this.outOfTime(vehicle, time.toMillis()) ? vehicle.expected : vehicle?.lost
    return lost && this.starts.get(lost) !== plate ? lost : undefined
  }

  /** The plates of the vehicles expected for each departure that has one at `time`. */
  byDeparture(time: DateTime): Map<Departure, string[]> {
    const now = time.toMillis()
    const plates = new Map<Departure, string[]>()
    for (const [plate, vehicle] of this.vehicles) {
      const { expected } = vehicle
      if (!expected || this.outOfTime(vehicle, now)) continue
      const named = plates.get(expected)
      if (named) named.push(plate)
      else plates.set(expected, [plate])
    }
    return plates
  }

  /**
   * Whether a vehicle is out of time for the departure it is held to be expected for: it is 3 min after the
   * departure time. It has lost the departure then.
   */
  private outOfTime({ expected }: Vehicle, now: number): boolean {
    return expected !== undefined && now >= this.times.get(expected)! + lostAfter * 60_000
  }

  /**
   * A vehicle started a departure: every other vehicle expected for it loses it. The vehicle is on a trip
   * from here, and is expected for the departure it continues to. Any other departure it was expected for is
   * dropped, which is no loss.
   */
  started(trip: TrackedTrip): void {
    const { departure, plate } = trip
    this.starts.set(departure, plate)
    for (const [other, vehicle] of this.vehicles) {
      if (other !== plate && vehicle.expected === departure) lose(vehicle)
    }
    // What it held before its trip before this one is let go: one start is taken back at most.
    const vehicle: Vehicle = { trip, before: { ...this.vehicles.get(plate), before: undefined } }
    this.vehicles.set(plate, vehicle)
    const next = this.continuesTo(trip)
    if (next) this.expect(plate, vehicle, next)
  }

  /**
   * The departure a vehicle on a trip continues to: the first later one of its line that it can be back in
   * time for. It is back by its start plus how long the line's past trips took, and in time when that is
   * before the departure's window closes. None when no past trip says how long.
   */
  private continuesTo({ departure, startedAt }: TrackedTrip): Departure | undefined {
    const took = this.tripDuration(departure)
    if (took === undefined) return undefined
    const backAt = startedAt.toMillis() + took * 1000
    const from = this.times.get(departure)!
    return this.departures.find(
      (later) => later.departure.line === departure.line && later.time > from && backAt < later.closes,
    )?.departure
  }

  /**
   * A start was taken back. It was no trip, so its vehicle is as it was before it: expected for what it was
   * then, unless another vehicle has started that since. It has lost the start's departure when it went into
   * the garage or took another line's road. One back by the first stop is expected for it as before.
   */
  takenBack(trip: TrackedTrip, why: TakenBack): void {
    const { departure, plate } = trip
    this.starts.delete(departure)
    let vehicle = this.vehicles.get(plate)
    if (vehicle?.trip === trip) {
      const { toAssign } = vehicle
      this.vehicles.set(plate, (vehicle = { ...vehicle.before, toAssign }))
      if (vehicle.expected) this.expect(plate, vehicle, vehicle.expected)
    }
    if (vehicle && why !== 'firstStop' && vehicle.expected === departure) lose(vehicle)
  }

  /**
   * A trip was lost in the garage, where it can't resume: its vehicle is on no trip from here, and isn't back.
   * It keeps the departure it should have been back for while upstream lists it, and has lost it when upstream
   * doesn't.
   */
  lostInGarage(trip: TrackedTrip): void {
    const vehicle = this.vehicles.get(trip.plate)
    if (vehicle?.trip !== trip) return
    vehicle.trip = vehicle.before = undefined
    if (vehicle.unlisted) lose(vehicle)
  }

  /**
   * A listing opens, and decides afresh what its vehicle is expected for: the departure due 0 to 9 min after
   * it opened, or nothing. Of two, the one due closest to 8 min after it opened, and the earlier of two as
   * close. What the vehicle was expected for or had lost before is dropped, which is no loss.
   *
   * One that opens while its vehicle is on a trip assigns nothing. Whether the trip goes on is known at the
   * listing's first fix, so the vehicle is as it was until then.
   */
  private listed({ plate, listedAt }: Listing): void {
    const opened = listedAt.toMillis()
    const due = this.departures.filter(({ time }) => time >= opened && time <= opened + assignedWithin * 60_000)
    const nearest = least(due, ({ time }) => Math.abs(time - (opened + assignedNearest * 60_000)))
    const together = due.filter(({ time }) => time === nearest?.time).map(({ departure }) => departure)
    const assigned: Assigned = together.length > 1 ? { undecided: together } : { expected: nearest?.departure }
    const vehicle = this.vehicles.get(plate)
    if (!vehicle?.trip) this.assign(plate, assigned)
    else {
      vehicle.toAssign = assigned
      vehicle.unlisted = undefined
    }
  }

  /** A vehicle is as its listing has it: expected for what that assigned, and for nothing else. */
  private assign(plate: string, { expected, undecided }: Assigned): Vehicle {
    const vehicle: Vehicle = { undecided }
    this.vehicles.set(plate, vehicle)
    if (expected) this.expect(plate, vehicle, expected)
    return vehicle
  }

  /**
   * A vehicle's new fix. Its listing's first says whether the trip it was on goes on, and which of two
   * departures due at the same time it is expected for. One that has its trip arrive has it back, and each
   * fix of a vehicle that is back says what it is expected for.
   */
  private observed({ plate, polledAt, lat, lng }: Observation): void {
    let vehicle = this.vehicles.get(plate)
    if (!vehicle) return
    const now = polledAt.toMillis()
    if (this.outOfTime(vehicle, now)) lose(vehicle)
    if (vehicle.toAssign) {
      // A trip that goes on is underway again. One that stays lost, or whose start was taken back, is over.
      if (vehicle.trip && !vehicle.trip.ended) vehicle.toAssign = undefined
      else vehicle = this.assign(plate, vehicle.toAssign)
    }
    if (vehicle.trip?.ended === 'arrived') {
      vehicle.trip = vehicle.before = undefined
      vehicle.choosing = true
    }
    if (vehicle.undecided) {
      const nearest = least(vehicle.undecided, (departure) => metresFromFirstStop(this.stops, departure, { lat, lng }))
      vehicle.undecided = undefined
      this.expect(plate, vehicle, nearest!)
    }
    if (vehicle.choosing) this.choose(plate, vehicle, { lat, lng }, now)
  }

  /**
   * What a vehicle that is back is expected for, by a fix of its: the first departure after the fix from the
   * first stop it is nearest there, whatever the line, and nothing when that stop has none left. Being
   * expected for another than before is no loss. At its departure's time the choice is fixed: the vehicle
   * starts that one or loses it.
   */
  private choose(plate: string, vehicle: Vehicle, at: { lat: number; lng: number }, now: number): void {
    const { expected } = vehicle
    if (expected && now >= this.times.get(expected)!) {
      vehicle.choosing = undefined
      return
    }
    const nearest = least(this.firstStops, (stop) => metresBetween(this.stops[stop]!, at))
    const next = this.departures.find(({ departure, time }) => departure.line.firstStop === nearest && time > now)
    if (next?.departure === expected) return
    vehicle.expected = undefined
    if (next) this.expect(plate, vehicle, next.departure)
  }

  /**
   * A listing closes: upstream unlisted its vehicle, which loses the departure it is expected for. A vehicle
   * on a trip keeps the departure it should be back for.
   */
  private unlisted({ plate }: Listing): void {
    const vehicle = this.vehicles.get(plate)
    if (!vehicle) return
    vehicle.toAssign = undefined
    if (vehicle.trip) vehicle.unlisted = true
    // What it held before its trip was its listing's, and is lost with it if the start is taken back.
    const assigned = vehicle.trip ? vehicle.before : vehicle
    if (!assigned) return
    assigned.undecided = assigned.choosing = undefined
    lose(assigned)
  }

  /** Makes a vehicle expected for a departure. It has lost it at once when another vehicle's start stands on it. */
  private expect(plate: string, vehicle: Vehicle, departure: Departure): void {
    vehicle.expected = departure
    const starter = this.starts.get(departure)
    if (starter !== undefined && starter !== plate) lose(vehicle)
  }
}

/** How far a place is from a departure's first stop, in metres. */
export function metresFromFirstStop(
  stops: Record<string, Stop>,
  { line }: Departure,
  place: { lat: number; lng: number },
): number {
  return metresBetween(stops[line.firstStop]!, place)
}

/** How far two places are from each other, in metres. */
function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return distance([a.lng, a.lat], [b.lng, b.lat], { units: 'meters' })
}

/** The one of `items` that `by` puts lowest, and the first of several as low. None of none. */
function least<T>(items: T[], by: (item: T) => number): T | undefined {
  let least: T | undefined
  for (const item of items) if (least === undefined || by(item) < by(least)) least = item
  return least
}

/**
 * A vehicle loses the departure it is expected for: it is expected for nothing, and names what it lost. One
 * that is back is expected for nothing more until it next finishes a trip or is listed anew.
 */
function lose(vehicle: Vehicle): void {
  if (!vehicle.expected) return
  vehicle.lost = vehicle.expected
  vehicle.expected = vehicle.choosing = undefined
}
