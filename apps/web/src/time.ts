import type { DateTime } from 'luxon'

/**
 * How a time reads on the page: 24-hour and in Turkey's time, whatever the phone is set to. `seconds` adds
 * them.
 */
export function formatTime(time: DateTime, { seconds = false } = {}) {
  return time
    .setZone('Europe/Istanbul')
    .setLocale('en-GB')
    .toFormat(seconds ? 'HH:mm:ss' : 'HH:mm')
}
