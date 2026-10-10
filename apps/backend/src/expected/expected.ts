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

/** A departure, with its time as a number. */
interface Timed {
  departure: Departure
  time: number
}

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
}

/**
 * One service day's expected vehicles, as the record's rows and the trips they make have them. It takes the
 * rows after the trip rules have, follows the starts those make, and is moved on by the clock. A vehicle is
 * expected for one departure at most, and a departure can have several.
 *
 * Every way of losing a departure leaves the same loss, which only the vehicle's next listing takes away. So
 * the clock may run ahead of the rows, as it does in a backend that has been up all day: a loss the clock
 * made before a row was read comes out as it does from the rows in time order.
 */
export class Expected implements TripsFollower {
  /** The day's departures, in the order they depart. */
  private readonly departures: Timed[]
  /** Their times, by departure. */
  private readonly times: Map<Departure, number>
  private readonly stops: Record<string, Stop>
  private readonly vehicles = new Map<string, Vehicle>()
  /** The plate of the vehicle whose start stands on each departure that has one. */
  private readonly starts = new Map<Departure, string>()

  /** `day` is a service day with a timetable, or one with none, which has no departure to expect a vehicle for. */
  constructor(data: Pick<Data, 'stops'>, day: ServiceDay) {
    this.stops = data.stops
    this.departures = day.departures.map((departure) => ({
      departure,
      time: departure.time.toLuxon(day.date).toMillis(),
    }))
    this.times = new Map(this.departures.map(({ departure, time }) => [departure, time]))
  }

  /** Takes the record's next row, after the trip rules have taken it. */
  take(row: RecordRow): void {
    if (row.kind === 'listed') this.listed(row.listing)
    else if (row.kind === 'observed') this.observed(row.observation)
    else if (row.kind === 'unlisted') this.unlisted(row.listing)
  }

  /**
   * Moves the day on to `time`. A vehicle expected for a departure loses it 3 min after the departure time.
   * That is noted of one whose start stands on the departure too. It is driving it, so `lostBy` doesn't say
   * that it lost it, unless that start is taken back.
   */
  advance(time: DateTime): void {
    const now = time.toMillis()
    for (const vehicle of this.vehicles.values()) {
      const { expected } = vehicle
      if (expected && now >= this.times.get(expected)! + lostAfter * 60_000) lose(vehicle)
    }
  }

  /** The departure a vehicle is expected for and hasn't started. */
  waitingFor(plate: string): Departure | undefined {
    const expected = this.vehicles.get(plate)?.expected
    return expected && this.starts.get(expected) !== plate ? expected : undefined
  }

  /** The departure a vehicle lost and hasn't started since. */
  lostBy(plate: string): Departure | undefined {
    const lost = this.vehicles.get(plate)?.lost
    return lost && this.starts.get(lost) !== plate ? lost : undefined
  }

  /** The plates of the vehicles expected for each departure that has one. */
  byDeparture(): Map<Departure, string[]> {
    const plates = new Map<Departure, string[]>()
    for (const [plate, { expected }] of this.vehicles) {
      if (!expected) continue
      const named = plates.get(expected)
      if (named) named.push(plate)
      else plates.set(expected, [plate])
    }
    return plates
  }

  /** A vehicle started a departure: every other vehicle expected for it loses it. */
  started({ departure, plate }: TrackedTrip): void {
    this.starts.set(departure, plate)
    for (const [other, vehicle] of this.vehicles) {
      if (other !== plate && vehicle.expected === departure) lose(vehicle)
    }
  }

  /**
   * A start was taken back. Its vehicle has lost the departure when it went into the garage or took another
   * line's road. One back by the first stop is expected for it as before.
   */
  takenBack({ departure, plate }: TrackedTrip, why: TakenBack): void {
    this.starts.delete(departure)
    const vehicle = this.vehicles.get(plate)
    if (vehicle && why !== 'firstStop' && vehicle.expected === departure) lose(vehicle)
  }

  /**
   * A listing opens, and decides afresh what its vehicle is expected for: the departure due 0 to 9 min after
   * it opened, or nothing. Of two, the one due closest to 8 min after it opened, and the earlier of two as
   * close. What the vehicle was expected for or had lost before is dropped, which is no loss.
   */
  private listed({ plate, listedAt }: Listing): void {
    const opened = listedAt.toMillis()
    const due = this.departures.filter(({ time }) => time >= opened && time <= opened + assignedWithin * 60_000)
    const off = ({ time }: Timed) => Math.abs(time - (opened + assignedNearest * 60_000))
    let nearest: Timed | undefined
    for (const candidate of due) if (!nearest || off(candidate) < off(nearest)) nearest = candidate
    const together = due.filter(({ time }) => time === nearest?.time).map(({ departure }) => departure)
    const vehicle: Vehicle = {}
    this.vehicles.set(plate, vehicle)
    if (together.length > 1) vehicle.undecided = together
    else if (nearest) this.expect(plate, vehicle, nearest.departure)
  }

  /** A vehicle's new fix. Its listing's first says which of two departures due at the same time it is expected for. */
  private observed({ plate, lat, lng }: Observation): void {
    const vehicle = this.vehicles.get(plate)
    if (!vehicle?.undecided) return
    const metresFrom = (departure: Departure) => metresFromFirstStop(this.stops, departure, { lat, lng })
    let nearest: Departure | undefined
    for (const departure of vehicle.undecided) {
      if (!nearest || metresFrom(departure) < metresFrom(nearest)) nearest = departure
    }
    vehicle.undecided = undefined
    this.expect(plate, vehicle, nearest!)
  }

  /** A listing closes: upstream unlisted its vehicle, which loses the departure it was expected for. */
  private unlisted({ plate }: Listing): void {
    const vehicle = this.vehicles.get(plate)
    if (!vehicle) return
    vehicle.undecided = undefined
    lose(vehicle)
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
  { lat, lng }: { lat: number; lng: number },
): number {
  const stop = stops[line.firstStop]!
  return distance([stop.lng, stop.lat], [lng, lat], { units: 'meters' })
}

/** A vehicle loses the departure it is expected for: it is expected for nothing, and names what it lost. */
function lose(vehicle: Vehicle): void {
  if (!vehicle.expected) return
  vehicle.lost = vehicle.expected
  vehicle.expected = undefined
}
