import type { LiveTrackedDeparture, RouteLine } from '@ring/types'

/**
 * A vehicle is at a stop from this far before it along its line's path to this far after, in metres: where a
 * stop passage has the stop reached and departed. A stop time is the time the stop is reached.
 */
export const around = 40

/** A point of a tracked bus's way: a place along its line's path, in metres, and when it is there, in ms. */
export interface Knot {
  time: number
  place: number
}

/** Each tracked departure's way, made once: a response's departure is the same for as long as the page holds it. */
const ways = new WeakMap<LiveTrackedDeparture, Knot[]>()

/**
 * A tracked bus's way as its estimates have it: from its latest fix, through where each stop ahead of the fix
 * is reached at that stop's time. A departure with no stop times has its fix alone.
 */
export function wayOf(line: RouteLine, departure: LiveTrackedDeparture): Knot[] {
  let way = ways.get(departure)
  if (!way) {
    const { fix, stopTimes = [] } = departure
    const departs = Date.parse(departure.time)
    way = [{ time: Date.parse(fix.time), place: fix.place }]
    for (const [position, seconds] of stopTimes.entries()) {
      const reached = (line.stops[position]?.place ?? -Infinity) - around
      // A stop time is never before the one of the stop before it: the way never runs back in time.
      if (reached > fix.place) way.push({ time: Math.max(departs + seconds * 1000, way.at(-1)!.time), place: reached })
    }
    ways.set(departure, way)
  }
  return way
}

/**
 * Where a tracked bus is along its line's path at `time`, in metres from the path's start as a stop's place
 * is: where its estimates put it. It drives from its latest fix to where each stop ahead is reached at a steady
 * speed, and stays where its line's last stop is reached. A bus with no stop times is on its latest fix.
 * `time` is in ms.
 */
export function placeAt(line: RouteLine, departure: LiveTrackedDeparture, time: number): number {
  const way = wayOf(line, departure)
  const next = way.findIndex((knot) => knot.time > time)
  if (next === 0) return way[0].place
  if (next < 0) return way.at(-1)!.place
  const [from, to] = [way[next - 1], way[next]]
  return from.place + ((time - from.time) / (to.time - from.time)) * (to.place - from.place)
}
