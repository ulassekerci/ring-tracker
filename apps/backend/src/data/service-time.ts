import { DateTime } from 'luxon'

const zone = 'Europe/Istanbul'

/** The hour a service day starts and ends at. */
const startHour = 6

/**
 * A moment placed on its service day: the day it belongs to, and how far into that day it is. A service day
 * runs from 06:00 to 06:00, so Friday's 00:30 is on Friday, after its 23:50, though the calendar says
 * Saturday.
 *
 * Two of them compare with `<` and `>`, as moments.
 */
export class ServiceTime {
  /** The service day, as the date it starts on: YYYY-MM-DD. */
  readonly day: string
  /** Minutes counted from the service day's 06:00, under 1440: 09:00 is 180 and 00:30 is 1110. */
  readonly minutes: number

  private constructor(day: string, minutes: number) {
    this.day = day
    this.minutes = minutes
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
    return new ServiceTime(shifted.toISODate()!, shifted.diff(shifted.startOf('day')).as('minutes'))
  }

  /**
   * The moment `minutes` after 06:00 of service day `day`. Minutes before 0 or from 1440 on land on the
   * service day they belong to.
   */
  static on(day: string, minutes: number): ServiceTime {
    if (!ServiceTime.isDay(day)) {
      throw new Error(`"${day}" is not a service day: expected a date as YYYY-MM-DD`)
    }
    return ServiceTime.fromLuxon(DateTime.fromISO(day, { zone }).plus({ hours: startHour, minutes }))
  }

  /** Whether a text names a service day: a real date, written YYYY-MM-DD. */
  static isDay(text: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && DateTime.fromISO(text, { zone }).isValid
  }

  /** How many minutes after 06:00 an HH:MM is, as files write it. Null when the text isn't an HH:MM. */
  static minutesOf(hhmm: string): number | null {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return null
    const [hours, minutes] = hhmm.split(':').map(Number)
    return ((hours - startHour + 24) % 24) * 60 + minutes
  }

  /** Whether its service day is a weekend day, by the date the day starts on. */
  get isWeekend(): boolean {
    return DateTime.fromISO(this.day, { zone }).weekday >= 6
  }

  /** As files and people write it: HH:MM. */
  get hhmm(): string {
    return this.toLuxon().toFormat('HH:mm')
  }

  /** The minutes from `other` to this one. Negative when this one is the earlier. */
  diff(other: ServiceTime): number {
    return this.toLuxon().diff(other.toLuxon()).as('minutes')
  }

  plus(minutes: number): ServiceTime {
    return ServiceTime.on(this.day, this.minutes + minutes)
  }

  toLuxon(): DateTime {
    return DateTime.fromISO(this.day, { zone }).plus({ hours: startHour, minutes: this.minutes })
  }

  toDate(): Date {
    return this.toLuxon().toJSDate()
  }

  /** The moment in milliseconds, which is what `<` and `>` compare. */
  valueOf(): number {
    return this.toLuxon().toMillis()
  }
}
