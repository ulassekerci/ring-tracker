import { DateTime } from 'luxon'
import { copy } from './copy.ts'

/** Turkey's zone, which every time and day on the page is read in. */
const zone = 'Europe/Istanbul'

/**
 * How a time reads on the page: 24-hour and in Turkey's time, whatever the phone is set to. `seconds` adds
 * them.
 */
export function formatTime(time: DateTime, { seconds = false } = {}) {
  return time
    .setZone(zone)
    .setLocale('en-GB')
    .toFormat(seconds ? 'HH:mm:ss' : 'HH:mm')
}

/**
 * How many minutes late a time is for when it was due, as the page reads the two: the minutes between what
 * they read, to the minute. None when it reads no later.
 */
function minutesLate(due: DateTime, time: DateTime): number | undefined {
  const late = Math.round(time.startOf('minute').diff(due.startOf('minute')).as('minutes'))
  return late > 0 ? late : undefined
}

/**
 * How a tracked bus's start reads on the page: its time, and how late that is for `due`, the time its
 * departure was due.
 */
export function formatStart(due: DateTime, started: DateTime): string {
  return copy.tracked.start(formatTime(started), minutesLate(due, started))
}

/**
 * The service day a time is on, as the date it starts on: YYYY-MM-DD. A service day runs from 06:00 to 06:00,
 * so 00:30 is still on the day before's.
 */
export function serviceDayOf(time: DateTime): string {
  return time.setZone(zone).minus({ hours: 6 }).toISODate()!
}

/** The service day after `day`. */
export function dayAfter(day: string): string {
  return DateTime.fromISO(day, { zone }).plus({ days: 1 }).toISODate()!
}

/** How a service day reads on the page: its day of the week and its date, as "Mon 12 Oct". */
export function formatDay(day: string): string {
  return DateTime.fromISO(day, { zone }).setLocale('en-GB').toFormat('ccc d LLL')
}
