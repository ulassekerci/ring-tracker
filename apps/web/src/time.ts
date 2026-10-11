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

/** A time as `formatTime` reads it, to the nearest minute: that one drops the seconds, so half a minute is added. */
export const formatNearestMinute = (time: DateTime) => formatTime(time.plus({ seconds: 30 }))

/** A likely time reads as the minutes to it while it is at most this far off, in seconds. */
const minutesWithin = 3600

/**
 * How a likely time reads on the page at `now`: as the minutes to it while it is within an hour, and as the
 * time it is when it is later. Both are to the nearest minute.
 */
export function formatLikelyTime(now: DateTime, time: DateTime): string {
  const seconds = time.diff(now).as('seconds')
  if (seconds > minutesWithin) return copy.stop.about(formatNearestMinute(time))
  const minutes = Math.round(seconds / 60)
  return minutes > 0 ? copy.stop.minutes(minutes) : copy.stop.now
}

/** A range is wide when it is more than this many minutes wide, by the minutes it reads. */
const wideOver = 6

/**
 * A range as the page reads it at `now`: the minutes to its two ends, to the nearest minute, and whether it is
 * wide by those numbers. An end that has passed reads 0.
 */
export function minutesTo(now: DateTime, { from, to }: { from: DateTime; to: DateTime }) {
  const [first, last] = [from, to].map((end) => Math.max(0, Math.round(end.diff(now).as('minutes'))))
  return { from: first, to: last, wide: last - first > wideOver }
}

/** A start reads as late once it is this many minutes late. */
const lateFrom = 5

/**
 * How many minutes late a start is for when its departure was due, as the page reads the two: the minutes
 * between what they read, to the minute. None when it is under `lateFrom`.
 */
function minutesLate(due: DateTime, started: DateTime): number | undefined {
  const late = Math.round(started.startOf('minute').diff(due.startOf('minute')).as('minutes'))
  return late >= lateFrom ? late : undefined
}

/**
 * How a tracked bus's start reads on the page. A late one reads as its own time and how late that is for
 * `due`, the time its departure was due. Any other reads as `due`: a start time a few minutes off it, with
 * nothing to say so, would pass for the departure time.
 */
export function formatStart(due: DateTime, started: DateTime): string {
  const late = minutesLate(due, started)
  return late === undefined ? formatTime(due) : copy.tracked.start(formatTime(started), late)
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
