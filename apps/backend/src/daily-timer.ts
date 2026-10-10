import { DateTime } from 'luxon'

const zone = 'Europe/Istanbul'

/** The longest after its time a timer still fires, in ms. One that goes off later than that skips the day. */
const longestLate = 60_000

/**
 * Calls `fire` each day at this time on campus, and at that time only. It doesn't fire when it is made, so a
 * backend that starts after the time skips that day. Neither does one whose machine slept through it.
 */
export function everyDayAt(time: { hour: number; minute: number }, fire: () => void): void {
  const wait = (until: DateTime) => {
    setTimeout(() => {
      const late = DateTime.now().diff(until).as('milliseconds')
      // A timer can go off before its time, by a ms or by as much as the clock was set back.
      if (late < 0) return wait(until)
      if (late <= longestLate) fire()
      wait(nextAt(time))
    }, until.diffNow().as('milliseconds'))
  }
  wait(nextAt(time))
}

/** The next time the clock on campus shows `time`, after now. */
function nextAt(time: { hour: number; minute: number }): DateTime {
  const now = DateTime.now().setZone(zone)
  const today = now.set({ ...time, second: 0, millisecond: 0 })
  return today > now ? today : today.plus({ days: 1 })
}
