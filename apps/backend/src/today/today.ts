import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { DateTime } from 'luxon'
import { serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data, Line, Polygon } from '../data/load.ts'
import type { Listing, Observation, RecordRead } from '../record/record.ts'
import { inTimeOrder } from '../record/service-day.ts'
import type { IdentifiedRow } from '../record/service-day.ts'
import { Garage } from '../trips/garage.ts'
import { Trips } from '../trips/trips.ts'
import type { TrackedTrip } from '../trips/trips.ts'
import { Departures } from './departures.ts'
import type { FinishedLine, NoTimetableDays, Starts, UnfinishedDeparture } from './departures.ts'

/**
 * Upstream can't be reached once the last successful poll is this old, in seconds. It is when the logger's
 * blind spot starts.
 */
const unreachableAfter = 10

/** A vehicle the map shows. */
export interface ShownVehicle {
  plate: string
  /** Its latest fix. */
  fix: Observation
  /** When its listing opened. */
  listedAt: DateTime
  /** Whether it is a tracked departure's vehicle. */
  tracked: boolean
}

/**
 * Today, as the backend holds it in memory: what the record says of the service day so far. It is made of
 * the record's rows, so a backend started mid-day holds the same today as one that ran all day, but for a
 * start the clock took back ahead of them: see `starts`.
 */
export class Today {
  private readonly data: Pick<Data, 'garage' | 'lines' | 'serviceDay' | 'stops'>
  private readonly campus: Polygon
  /** The service day today is. */
  private day: string
  /** The service day's departures. */
  private departures!: Departures
  /** The service day's trips, as the rows taken so far make them. */
  private trips!: Trips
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
  constructor(data: Pick<Data, 'campus' | 'garage' | 'lines' | 'serviceDay' | 'stops'>, time: DateTime) {
    this.data = data
    this.campus = data.campus
    this.garage = new Garage(data.garage)
    this.day = serviceDayOf(time)
    this.startDay()
  }

  /** Starts the service day today is: its departures, with no trip yet. */
  private startDay(): void {
    const day = this.data.serviceDay(this.day)
    this.departures = new Departures(this.data, day)
    this.trips = new Trips(this.data, day)
  }

  /** Every line, in the order of `lines.json`. */
  get lines(): Line[] {
    return this.data.lines
  }

  /** What today says of having no timetable. */
  get noTimetable(): NoTimetableDays {
    return this.departures.noTimetable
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
    for (const row of inTimeOrder(open)) this.trips.take(row)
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
    for (const row of inTimeOrder(rows)) this.trips.take(row)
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
   * departure's vehicle, and any other that is outside the garage and inside the campus polygon.
   */
  shown(time: DateTime): ShownVehicle[] {
    const shown: ShownVehicle[] = []
    if (this.upstreamUnreachable) return shown
    const tracked = new Set([...this.starts(time).values()].flatMap((trip) => (trip ? [trip.plate] : [])))
    for (const { plate, listedAt } of this.open.values()) {
      const fix = this.latest.get(plate)
      if (!fix) continue
      if (tracked.has(plate)) shown.push({ plate, fix, listedAt, tracked: true })
      else if (!this.garage.holds(plate, time) && booleanPointInPolygon([fix.lng, fix.lat], this.campus)) {
        shown.push({ plate, fix, listedAt, tracked: false })
      }
    }
    return shown.sort((a, b) => (a.plate < b.plate ? -1 : 1))
  }

  /** The departures of today that haven't finished at `time`, in the order they depart. */
  unfinished(time: DateTime): UnfinishedDeparture[] {
    return this.departures.unfinished(time, this.starts(time))
  }

  /** The lines that have no departure left today at `time`, of those that had one. */
  finishedLines(time: DateTime): FinishedLine[] {
    return this.departures.finishedLines(time, this.starts(time))
  }

  /**
   * Today's starts that stand at `time`, each with its trip while that is on the map. A trip is on the map
   * until it ends: on arrival, when its listing closes, or when its vehicle starts another trip. While
   * upstream can't be reached every listing counts as closed, so no trip is on the map then.
   *
   * A vehicle is in the garage 2 min into its stay by `time`, the backend's clock, as it is in `shown`, and
   * not once a poll has been successful that long into it. The clock is ahead of the rows the backend has
   * read by the time a poll takes to reach it. So a start can be taken back here before a row from short of
   * the 2 min is read, which the derivation and a backend started later read first.
   */
  private starts(time: DateTime): Starts {
    const standing = this.trips.standing(time)
    const onTheMap = (trip: TrackedTrip) => !trip.ended && !this.upstreamUnreachable
    return new Map([...standing].map(([departure, trip]) => [departure, onTheMap(trip) ? trip : undefined]))
  }
}

const listed = (listing: Listing): IdentifiedRow => ({ id: listing.id, row: { kind: 'listed', listing } })
const unlisted = (listing: Listing): IdentifiedRow => ({ id: listing.id, row: { kind: 'unlisted', listing } })
