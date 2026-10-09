import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { DateTime } from 'luxon'
import { serviceDayOf, ServiceTime } from '../data/load.ts'
import type { Data, Line, Polygon } from '../data/load.ts'
import type { Listing, Observation, RecordRead } from '../record/record.ts'
import { Garage } from '../trips/garage.ts'
import { Departures } from './departures.ts'
import type { FinishedLine, NoTimetableDays, UnfinishedDeparture } from './departures.ts'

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
}

/**
 * Today, as the backend holds it in memory: what the record says of the service day so far. It is made of
 * the record's rows alone, so a backend started mid-day holds the same today as one that ran all day.
 */
export class Today {
  private readonly data: Pick<Data, 'lines' | 'serviceDay'>
  private readonly campus: Polygon
  /** The service day today is. */
  private day: string
  /** The service day's departures. */
  private departures: Departures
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
  constructor(data: Pick<Data, 'campus' | 'garage' | 'lines' | 'serviceDay'>, time: DateTime) {
    this.data = data
    this.campus = data.campus
    this.garage = new Garage(data.garage)
    this.day = serviceDayOf(time)
    this.departures = new Departures(data, this.day)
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
   * Moves today on to `time`. At 06:00 the service day rolls over and today starts empty: it holds no fix
   * and no stay in the garage, and its departures are the new day's. The listings still open stay open.
   */
  advance(time: DateTime): void {
    const day = serviceDayOf(time)
    // A clock set back over 06:00 doesn't bring the day before back.
    if (day <= this.day) return
    this.day = day
    this.departures = new Departures(this.data, day)
    this.latest.clear()
    this.garage.clear()
  }

  /** Takes what one read of the record holds. `time` is when the read came back. */
  take(read: RecordRead, time: DateTime): void {
    this.advance(time)
    const from = this.from
    for (const listing of read.listings) if (!listing.unlistedAt) this.open.set(listing.id, listing)
    for (const listing of read.closed) this.open.delete(listing.id)
    for (const observation of read.observations) {
      // The read may have been asked for before 06:00.
      if (observation.polledAt < from) continue
      this.latest.set(observation.plate, observation)
      this.garage.add(observation.plate, observation)
    }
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
   * The vehicles shown at `time`, in the order of their plates: those upstream lists that are outside the
   * garage and inside the campus polygon.
   */
  shown(time: DateTime): ShownVehicle[] {
    const shown: ShownVehicle[] = []
    if (this.upstreamUnreachable) return shown
    for (const { plate, listedAt } of this.open.values()) {
      const fix = this.latest.get(plate)
      if (!fix || this.garage.holds(plate, time)) continue
      if (booleanPointInPolygon([fix.lng, fix.lat], this.campus)) shown.push({ plate, fix, listedAt })
    }
    return shown.sort((a, b) => (a.plate < b.plate ? -1 : 1))
  }

  /** The departures of today that haven't finished at `time`, in the order they depart. */
  unfinished(time: DateTime): UnfinishedDeparture[] {
    return this.departures.unfinished(time)
  }

  /** The lines that have no departure left today at `time`, of those that had one. */
  finishedLines(time: DateTime): FinishedLine[] {
    return this.departures.finishedLines(time)
  }
}
