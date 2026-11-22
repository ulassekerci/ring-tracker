import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { DateTime } from 'luxon'
import { serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data, Departure, Line, Polygon } from '../data/load.ts'
import { Expected, metresFromFirstStop } from '../expected/expected.ts'
import type { Predictor } from '../predictor/predictor.ts'
import type { Listing, Observation, RecordRead } from '../record/record.ts'
import { inTimeOrder } from '../record/service-day.ts'
import type { IdentifiedRow, RecordRow } from '../record/service-day.ts'
import { Garage } from '../trips/garage.ts'
import { atFirstStop, Trips } from '../trips/trips.ts'
import type { TrackedTrip } from '../trips/trips.ts'
import { Departures } from './departures.ts'
import type { ExpectedVehicles, FinishedLine, NoTimetableDays, UnfinishedDeparture } from './departures.ts'
import type { OnTheMap, Starts } from './starts.ts'

/**
 * Upstream can't be reached once the last successful poll is this old, in seconds. It is when the logger's
 * blind spot starts.
 */
const unreachableAfter = 35

/** A tracked trip loses its tracking once its vehicle's latest fix is over this old, in seconds. */
const trackedFor = 60

/**
 * Where a vehicle's latest fix is, by a departure: inside the garage polygon, within 150 m of the departure's
 * first stop, which is the distance a leave-event is read by, or anywhere else. One fix inside the polygon is
 * enough, with no stay of 2 min.
 */
export type VehicleAt = 'garage' | 'firstStop' | 'elsewhere'

/**
 * A vehicle the map shows: a tracked departure's vehicle, a waiting bus, which is expected for a departure
 * and on no trip, or an unmatched vehicle.
 */
export type ShownVehicle = ListedVehicle &
  (
    | { kind: 'tracked' }
    /** `at` is where its latest fix is, by the departure it is expected for. */
    | { kind: 'waiting'; at: VehicleAt }
    | { kind: 'unmatched'; lost?: LostDeparture }
  )

/** A vehicle upstream lists that has a fix today. */
interface ListedVehicle {
  plate: string
  /** Its latest fix. */
  fix: Observation
  /** When its listing opened. */
  listedAt: DateTime
}

/** The departure an unmatched vehicle lost, while that departure's window is open. */
export interface LostDeparture {
  line: Line
  /** Its departure time. */
  time: DateTime
  /** Where the vehicle's latest fix is, by it. */
  at: VehicleAt
}

/**
 * Today, as the backend holds it in memory: what the record says of the service day so far. It is made of
 * the record's rows, so a backend started mid-day holds the same today as one that ran all day, but for a
 * start the clock took back ahead of them: see `starts`.
 */
export class Today {
  private readonly data: Pick<Data, 'garage' | 'lines' | 'serviceDay' | 'stops'>
  private readonly campus: Polygon
  private readonly garagePolygon: Polygon
  /** What today's estimates are counted from: `learn` gives it another. */
  predictor: Predictor
  /** The service day today is. */
  private day: string
  /** The service day's departures. */
  private departures!: Departures
  /** The service day's trips, as the rows taken so far make them. */
  private trips!: Trips
  /** The service day's expected vehicles, as those rows and trips have them. */
  private expected!: Expected
  /** The open listings, by the id of their rows. One that opened before today's 06:00 is held too. */
  private readonly open = new Map<number, Listing>()
  /** Each vehicle's latest fix of today, by plate. */
  private readonly latest = new Map<string, Observation>()
  /** The stays today's fixes make. */
  private readonly garage: Garage
  /** The time of the last successful poll, as the last read had it. */
  private lastSuccessfulPoll?: DateTime
  /**
   * Whether upstream couldn't be reached at the last read. Every listing then counts as closed, before the
   * logger has written that it is.
   */
  upstreamUnreachable = true

  /** `time` is the time it is: today is the service day it is on. */
  constructor(
    data: Pick<Data, 'campus' | 'garage' | 'lines' | 'serviceDay' | 'stops'>,
    time: DateTime,
    predictor: Predictor,
  ) {
    this.data = data
    this.campus = data.campus
    this.garagePolygon = data.garage
    this.garage = new Garage(data.garage)
    this.predictor = predictor
    this.day = serviceDayOf(time)
    this.startDay()
  }

  /** Starts the service day today is: its departures, with no trip yet. */
  private startDay(): void {
    const day = this.data.serviceDay(this.day)
    this.departures = new Departures(this.data, day, this.predictor)
    this.expected = new Expected(this.data, day)
    this.trips = new Trips(this.data, day, this.expected)
  }

  /**
   * Takes the predictor a newer nightly run left: every estimate of today is counted again, from it. What
   * the record says of today stays as it is.
   */
  learn(predictor: Predictor): void {
    this.predictor = predictor
    this.departures = new Departures(this.data, this.data.serviceDay(this.day), predictor)
  }

  /** Gives the rules the record's next row: the trip rules first, whose starts the expected vehicles follow. */
  private feed(row: RecordRow): void {
    this.trips.take(row)
    this.expected.take(row)
  }

  /** Every line, in the order of `lines.json`. */
  get lines(): Line[] {
    return this.data.lines
  }

  /** What today says of having no timetable. */
  get noTimetable(): NoTimetableDays {
    return this.departures.noTimetable
  }

  /** The lines whose estimates don't show today. */
  get noEstimates(): ReadonlySet<Line> {
    return this.departures.noEstimates
  }

  /** The 06:00 today runs from. A row of the record from before it isn't today's. */
  get from(): DateTime {
    return new ServiceTime(0).toLuxon(this.day)
  }

  /**
   * Moves today on to `time`. At 06:00 the service day rolls over and today starts empty: it holds no fix,
   * no stay in the garage and no trip, and its departures are the new day's. The listings still open stay
   * open, and the new day's trips have them from the start.
   */
  advance(time: DateTime): void {
    const day = serviceDayOf(time)
    // A clock set back over 06:00 doesn't bring the day before back.
    if (day <= this.day) return
    this.day = day
    this.startDay()
    this.latest.clear()
    this.garage.clear()
    const open = [...this.open.values()].map((listing) => listed(listing))
    for (const row of inTimeOrder(open)) this.feed(row)
  }

  /**
   * Takes what one read of the record holds. `time` is when the read came back. The trip rules get its rows
   * in time order, as the derivation gives them a day's. A read holds every row up to its last successful
   * poll but a listing's close, which the logger writes a few polls after the time it gives it. That row is
   * its listing's last whenever it comes, and the trip rules read it for its vehicle alone, so they make the
   * same of it as the derivation does.
   */
  take(read: RecordRead, time: DateTime): void {
    this.advance(time)
    const from = this.from
    const rows: IdentifiedRow[] = []
    for (const listing of read.listings) {
      rows.push(listed(listing))
      if (listing.unlistedAt) rows.push(unlisted(listing))
      else this.open.set(listing.id, listing)
    }
    for (const listing of read.closed) {
      rows.push(unlisted(listing))
      this.open.delete(listing.id)
    }
    // A blind spot and an observation come in the order of their ids, which the read doesn't carry.
    read.blindSpots.forEach((blindSpot, id) => rows.push({ id, row: { kind: 'blindSpot', blindSpot } }))
    read.observations.forEach((observation, id) => {
      // The read may have been asked for before 06:00.
      if (observation.polledAt < from) return
      this.latest.set(observation.plate, observation)
      this.garage.add(observation.plate, observation)
      rows.push({ id, row: { kind: 'observed', observation } })
    })
    for (const row of inTimeOrder(rows)) this.feed(row)
    this.lastSuccessfulPoll = read.lastSuccessfulPoll
    this.noteRead(time)
  }

  /**
   * Notes a read at `time`, also one that failed and brought nothing. Whether upstream can be reached is
   * decided here, where the last successful poll's time is as new as the backend can have it.
   */
  noteRead(time: DateTime): void {
    const last = this.lastSuccessfulPoll
    this.upstreamUnreachable = !last || time.diff(last).as('seconds') >= unreachableAfter
  }

  /**
   * The vehicles shown at `time`, in the order of their plates: of those upstream lists, a tracked
   * departure's vehicle, a waiting bus wherever it is, and any other that is outside the garage and inside
   * the campus polygon.
   */
  shown(time: DateTime): ShownVehicle[] {
    const shown: ShownVehicle[] = []
    const onTheMap = new Map<string, OnTheMap>()
    for (const { trip, onTheMap: as } of this.starts(time).values()) if (as) onTheMap.set(trip.plate, as)
    for (const vehicle of this.listedVehicles()) {
      const { plate, fix } = vehicle
      const as = onTheMap.get(plate)
      // A ghost bus names no vehicle, and its own isn't shown.
      if (as === 'ghostBus') continue
      const waitingFor = this.expected.waitingFor(plate, time)
      if (as === 'tracked') shown.push({ ...vehicle, kind: 'tracked' })
      else if (waitingFor) shown.push({ ...vehicle, kind: 'waiting', at: this.whereBy(waitingFor, fix) })
      else if (!this.garage.holds(plate, time) && booleanPointInPolygon([fix.lng, fix.lat], this.campus)) {
        const lost = this.lostBy(plate, fix, time)
        shown.push({ ...vehicle, kind: 'unmatched', ...(lost && { lost }) })
      }
    }
    return shown.sort((a, b) => (a.plate < b.plate ? -1 : 1))
  }

  /** The departures of today that haven't finished at `time`, in the order they depart. */
  unfinished(time: DateTime): UnfinishedDeparture[] {
    const starts = this.starts(time)
    return this.departures.unfinished(time, starts, this.expectedVehicles(time))
  }

  /** The lines that have no departure left today at `time`, of those that had one. */
  finishedLines(time: DateTime): FinishedLine[] {
    return this.departures.finishedLines(time, this.starts(time))
  }

  /** The vehicles upstream lists, each with its latest fix. While upstream can't be reached it lists none. */
  private listedVehicles(): ListedVehicle[] {
    if (this.upstreamUnreachable) return []
    return [...this.open.values()].flatMap(({ plate, listedAt }) => {
      const fix = this.latest.get(plate)
      return fix ? [{ plate, fix, listedAt }] : []
    })
  }

  /**
   * The plates of the listed vehicles expected for each departure that has an expected vehicle at `time`, the
   * one whose latest fix is nearest the departure's first stop first. One upstream doesn't list isn't among
   * them.
   */
  private expectedVehicles(time: DateTime): ExpectedVehicles {
    const fixes = new Map(this.listedVehicles().map(({ plate, fix }) => [plate, fix]))
    return new Map(
      [...this.expected.byDeparture(time)].map(([departure, plates]) => {
        const listed = plates.flatMap((plate) => {
          const fix = fixes.get(plate)
          return fix ? [{ plate, metres: metresFromFirstStop(this.data.stops, departure, fix) }] : []
        })
        listed.sort((a, b) => a.metres - b.metres || (a.plate < b.plate ? -1 : 1))
        return [departure, listed.map(({ plate }) => plate)]
      }),
    )
  }

  /** The departure a vehicle lost, while that departure's window is open at `time`. `fix` is its latest. */
  private lostBy(plate: string, fix: Observation, time: DateTime): LostDeparture | undefined {
    const lost = this.expected.lostBy(plate, time)
    if (!lost || time >= lost.window.to.toLuxon(this.day)) return undefined
    return { line: lost.line, time: lost.time.toLuxon(this.day), at: this.whereBy(lost, fix) }
  }

  /** Where a fix is, by a departure. */
  private whereBy(departure: Departure, fix: Observation): VehicleAt {
    if (booleanPointInPolygon([fix.lng, fix.lat], this.garagePolygon)) return 'garage'
    return metresFromFirstStop(this.data.stops, departure, fix) <= atFirstStop ? 'firstStop' : 'elsewhere'
  }

  /**
   * Today's starts that stand at `time`, each with its trip and how that is on the map. A trip is tracked
   * until it ends, while its vehicle's latest fix is at most 60 s old. Once it is older, or the trip was lost
   * when its listing closed, the trip is a ghost bus carried on from its last fix, until it is over. While
   * upstream can't be reached every listing counts as closed, so every trip that isn't over is a ghost bus
   * then.
   *
   * A vehicle is in the garage 2 min into its stay by `time`, the backend's clock, as it is in `shown`, and
   * not once a poll has been successful that long into it. The clock is ahead of the rows the backend has
   * read by the time a poll takes to reach it. So a start can be taken back here before a row from short of
   * the 2 min is read, which the derivation and a backend started later read first.
   */
  private starts(time: DateTime): Starts {
    const standing = this.trips.standing(time)
    const onTheMap = (trip: TrackedTrip): OnTheMap | undefined => {
      if (this.trips.isOver(trip)) return undefined
      // A trip whose vehicle has no fix today has none to be tracked by.
      const fix = this.latest.get(trip.plate)
      const fresh = !!fix && time.diff(fix.time).as('seconds') <= trackedFor
      return !trip.ended && !this.upstreamUnreachable && fresh ? 'tracked' : 'ghostBus'
    }
    return new Map([...standing].map(([departure, trip]) => [departure, { trip, onTheMap: onTheMap(trip) }]))
  }
}

const listed = (listing: Listing): IdentifiedRow => ({ id: listing.id, row: { kind: 'listed', listing } })
const unlisted = (listing: Listing): IdentifiedRow => ({ id: listing.id, row: { kind: 'unlisted', listing } })
