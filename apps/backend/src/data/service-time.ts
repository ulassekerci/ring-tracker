import { DateTime, Duration } from 'luxon'

const zone = 'Europe/Istanbul'

/** The hour a service day starts and ends at. */
const startHour = 6

/** What `plus` and `minus` move a service time by. */
type Length = { hours?: number; minutes?: number; seconds?: number }

/**
 * A time of a service day, as the seconds from the day's 06:00. A service day runs from 06:00 to 06:00, so
 * 00:30 comes after 23:50. Two of them compare with `<` and `>`.
 *
 * It doesn't know which service day it is on: a timetable's 09:00 is the same service time on every day it
 * runs. A time that does is a luxon `DateTime`, which `fromLuxon` reads and `toLuxon` gives.
 */
export class ServiceTime {
  /**
   * Whole seconds from the service day's 06:00: 09:00 is 10800 and 00:30 is 66600. What is under a second is
   * dropped. `plus` and `minus` can take it under 0 or past 86400, and it is then still counted from the
   * same 06:00.
   */
  readonly seconds: number

  constructor(seconds: number) {
    this.seconds = Math.floor(seconds)
  }

  static now(): ServiceTime {
    return ServiceTime.fromLuxon(DateTime.now())
  }

  /** The service time of a `DateTime`, whatever zone it is in. `serviceDayOf` gives its service day. */
  static fromLuxon(luxon: DateTime): ServiceTime {
    const shifted = shift(luxon)
    return new ServiceTime((shifted.toMillis() - shifted.startOf('day').toMillis()) / 1000)
  }

  /** Reads a text written in a luxon format, as files write HH:mm. Null when the text isn't written so. */
  static fromFormat(text: string, format: string): ServiceTime | null {
    const luxon = DateTime.fromFormat(text, format, { zone })
    // Luxon also reads what the format wouldn't write, such as 24:00.
    return luxon.isValid && luxon.toFormat(format) === text ? ServiceTime.fromLuxon(luxon) : null
  }

  /** The `DateTime` it is on service day `day`. Friday's 00:30 is Saturday 00:30 on the calendar. */
  toLuxon(day: string): DateTime {
    return startOf(day).plus({ seconds: this.seconds })
  }

  /** How far this one is after `other`. Negative when it is the earlier, as luxon's own `diff` is. */
  diff(other: ServiceTime): Duration {
    return Duration.fromObject({ seconds: this.seconds - other.seconds })
  }

  plus(length: Length): ServiceTime {
    return new ServiceTime(this.seconds + Duration.fromObject(length).as('seconds'))
  }

  minus(length: Length): ServiceTime {
    return new ServiceTime(this.seconds - Duration.fromObject(length).as('seconds'))
  }

  /** As people read and write it: HH:MM. */
  toHuman(): string {
    const start = DateTime.fromObject({ hour: startHour }, { zone })
    return start.plus({ seconds: this.seconds }).toFormat('HH:mm')
  }

  toJSON(): number {
    return this.seconds
  }

  /** Its seconds, which is what `<` and `>` compare. */
  valueOf(): number {
    return this.seconds
  }
}

/** The service day a `DateTime` is on, as the date the day starts on: YYYY-MM-DD. */
export function serviceDayOf(luxon: DateTime): string {
  return shift(luxon).toISODate()!
}

/** The service day after `day`. */
export function dayAfter(day: string): string {
  return serviceDayOf(startOf(day).plus({ days: 1 }))
}

/** The service day before `day`. */
export function dayBefore(day: string): string {
  return daysBefore(day, 1)
}

/** The service day `days` days before `day`. */
export function daysBefore(day: string, days: number): string {
  return serviceDayOf(startOf(day).minus({ days }))
}

/** Whether a text names a service day: a real date, written YYYY-MM-DD. */
export function isServiceDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && DateTime.fromISO(text, { zone }).isValid
}

/** Whether a service day is a weekend day, by the date it starts on. */
export function isWeekend(day: string): boolean {
  return startOf(day).weekday >= 6
}

/** Counted from 06:00, a service day is a calendar day counted from midnight. */
function shift(luxon: DateTime): DateTime {
  if (!luxon.isValid) {
    throw new Error(`not a valid DateTime: ${luxon.invalidExplanation ?? luxon.invalidReason}`)
  }
  return luxon.setZone(zone).minus({ hours: startHour })
}

/** The 06:00 a service day starts at. */
function startOf(day: string): DateTime {
  if (!isServiceDay(day)) throw new Error(`"${day}" is not a service day: expected a date as YYYY-MM-DD`)
  return DateTime.fromISO(day, { zone }).plus({ hours: startHour })
}
