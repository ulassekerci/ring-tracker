import type { LiveDeparture, LiveTrackedDeparture, RouteLine } from '@ring/types'
import type { GhostDeparture } from './ghost.ts'

/**
 * A vehicle is at a stop from this far before it along its line's path to this far after, in metres: where a
 * stop passage has the stop reached and departed. A stop time is the time the stop is reached.
 */
export const around = 40

/**
 * A departure whose bus the page places along its line's path: a tracked one, or a ghost bus that has its stop
 * times. A ghost bus that lost its tracking has its last fix too.
 */
export type PlacedDeparture = LiveTrackedDeparture | GhostDeparture

/** The fix a departure's stop times count from: a tracked one's latest, or a lost one's last. */
export const fixOf = (departure: LiveDeparture) => ('fix' in departure ? departure.fix : undefined)

/** A point of a bus's way: a place along its line's path, in metres, and when it is there, in ms. */
export interface Knot {
  time: number
  place: number
}

/** Each departure's way, made once: a response's departure is the same for as long as the page holds it. */
const ways = new WeakMap<PlacedDeparture, Knot[]>()

/**
 * A bus's way as its estimates have it. A tracked bus's is from its latest fix, through where each stop ahead
 * of the fix is reached at that stop's time: a departure with no stop times has its fix alone. A ghost bus that
 * lost its tracking has the way its tracked departure had at its last fix. Any other ghost bus's is from its
 * line's first stop at its departure time, through where that stop is departed at its stop time, and on as a
 * tracked bus's.
 */
export function wayOf(line: RouteLine, departure: PlacedDeparture): Knot[] {
  let way = ways.get(departure)
  if (!way) {
    const { stopTimes = [] } = departure
    const fix = fixOf(departure)
    const departs = Date.parse(departure.time)
    const from = fix
      ? { time: Date.parse(fix.time), place: fix.place }
      : { time: departs, place: line.stops[0]?.place ?? 0 }
    way = [from]
    for (const [position, seconds] of stopTimes.entries()) {
      const stop = line.stops[position]?.place ?? -Infinity
      // A stop time is when the stop is reached, and the first one of a ghost bus that never started when its
      // first stop is departed.
      const timed = !fix && position === 0 ? stop + around : stop - around
      // A stop time is never before the one of the stop before it: the way never runs back in time.
      if (timed > from.place) way.push({ time: Math.max(departs + seconds * 1000, way.at(-1)!.time), place: timed })
    }
    ways.set(departure, way)
  }
  return way
}

/**
 * Where a bus is along its line's path at `time`, in metres from the path's start as a stop's place is: where
 * its estimates put it. It drives from where its way starts to where each stop ahead is reached at a steady
 * speed, and stays where its line's last stop is reached. A tracked bus with no stop times is on its latest
 * fix. `time` is in ms.
 */
export function placeAt(line: RouteLine, departure: PlacedDeparture, time: number): number {
  const way = wayOf(line, departure)
  const next = way.findIndex((knot) => knot.time > time)
  if (next === 0) return way[0].place
  if (next < 0) return way.at(-1)!.place
  const [from, to] = [way[next - 1], way[next]]
  return from.place + ((time - from.time) / (to.time - from.time)) * (to.place - from.place)
}
