import { DateTime } from 'luxon'

const zone = 'Europe/Istanbul'

/** The hour a service day starts and ends at. */
const startHour = 6

/**
 * A moment placed on its service day: the day it belongs to, and how far into that day it is. A service day
 * runs from 06:00 to 06:00, so Friday's 00:30 is on Friday, after its 23:50, though the calendar says
 * Saturday.
 *
 * It is held to the millisecond, as a `Date` is, so a moment comes back as it went in. Two of them compare
 * with `<` and `>`, as moments.
 */
export class ServiceTime {
  /** The service day, as the date it starts on: YYYY-MM-DD. */
  readonly day: string
  /** Seconds counted from the service day's 06:00, under 86400: 09:00 is 10800 and 00:30 is 66600. */
  readonly seconds: number

  private constructor(day: string, seconds: number) {
    this.day = day
    this.seconds = seconds
  }

  static now(): ServiceTime {
    return ServiceTime.fromLuxon(DateTime.now())
  }

  static fromDate(moment: Date): ServiceTime {
    return ServiceTime.fromLuxon(DateTime.fromJSDate(moment))
  }

  static fromLuxon(moment: DateTime): ServiceTime {
    if (!moment.isValid) throw new Error(`not a moment: ${moment.invalidExplanation ?? moment.invalidReason}`)
    // Counted from 06:00, the service day is a calendar day counted from midnight.
    const shifted = moment.setZone(zone).minus({ hours: startHour })
    const milliseconds = Math.round(shifted.diff(shifted.startOf('day')).as('milliseconds'))
    return new ServiceTime(shifted.toISODate()!, milliseconds / 1000)
  }

  /**
   * The moment `seconds` after 06:00 of service day `day`. Seconds before 0 or from 86400 on land on the
   * service day they belong to.
   */
  static on(day: string, seconds: number): ServiceTime {
    if (!ServiceTime.isDay(day)) {
      throw new Error(`"${day}" is not a service day: expected a date as YYYY-MM-DD`)
    }
    const start = DateTime.fromISO(day, { zone }).plus({ hours: startHour })
    return ServiceTime.fromLuxon(start.plus({ milliseconds: Math.round(seconds * 1000) }))
  }

  /** Whether a text names a service day: a real date, written YYYY-MM-DD. */
  static isDay(text: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && DateTime.fromISO(text, { zone }).isValid
  }

  /** How many seconds after 06:00 an HH:MM is, as files write it. Null when the text isn't an HH:MM. */
  static secondsOf(hhmm: string): number | null {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return null
    const [hours, minutes] = hhmm.split(':').map(Number)
    return (((hours - startHour + 24) % 24) * 60 + minutes) * 60
  }

  /** Whether its service day is a weekend day, by the date the day starts on. */
  get isWeekend(): boolean {
    return DateTime.fromISO(this.day, { zone }).weekday >= 6
  }

  /** As files and people write it: HH:MM. */
  get hhmm(): string {
    return this.toLuxon().toFormat('HH:mm')
  }

  /** The seconds from `other` to this one. Negative when this one is the earlier. */
  diff(other: ServiceTime): number {
    return (this.valueOf() - other.valueOf()) / 1000
  }

  plus(seconds: number): ServiceTime {
    return ServiceTime.on(this.day, this.seconds + seconds)
  }

  toLuxon(): DateTime {
    return DateTime.fromMillis(this.valueOf(), { zone })
  }

  toDate(): Date {
    return new Date(this.valueOf())
  }

  /** The moment in milliseconds since 1970, which is what `<` and `>` compare. */
  valueOf(): number {
    const start = DateTime.fromISO(this.day, { zone }).plus({ hours: startHour })
    return start.toMillis() + Math.round(this.seconds * 1000)
  }
}
