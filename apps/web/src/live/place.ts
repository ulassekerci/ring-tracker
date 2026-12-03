import type { LiveDeparture, LiveTrackedDeparture, RouteLine } from '@ring/types'
import type { GhostDeparture } from './ghost.ts'

/**
 * A vehicle is at a stop from this far before it along its line's path to this far after, in metres: where a
 * stop passage has the stop reached and departed. A stop time is the time the stop is reached, and a departed
 * time the time it is departed.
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
 * of the fix is reached at that stop's time, 40 m before the stop, and where each is departed at its departed
 * time, 40 m past it: a departure with no stop times has its fix alone. A ghost bus that lost its tracking has
 * the way its tracked departure had at its last fix. Any other ghost bus's is from its line's first stop at its
 * departure time, through where that stop is departed at its stop time, and on as a tracked bus's.
 *
 * At a stop its times leave time to wait at, it waits on the stop: see `withWaits`.
 */
export function wayOf(line: RouteLine, departure: PlacedDeparture): Knot[] {
  let way = ways.get(departure)
  if (!way) ways.set(departure, (way = withWaits(timedWay(line, departure))))
  return way
}

/**
 * A point of a bus's way that a time of its gives. Where it is a stop's departed mark, `stopPlace` is where that
 * stop is.
 */
type Mark = Knot & { stopPlace?: number }

/**
 * A bus's way through where its times put it, with no waits. Its marks are in the order of its line's path:
 * `data/` has two stops in a row at least 80 m apart.
 */
function timedWay(line: RouteLine, departure: PlacedDeparture): Mark[] {
  const { stopTimes = [], departedTimes = [] } = departure
  const fix = fixOf(departure)
  const departs = Date.parse(departure.time)
  const from = fix
    ? { time: Date.parse(fix.time), place: fix.place }
    : { time: departs, place: line.stops[0]?.place ?? 0 }
  const last = line.stops.length - 1
  const marks: Mark[] = []
  for (const [position, seconds] of stopTimes.entries()) {
    const stop = line.stops[position]?.place ?? -Infinity
    // A stop time is when the stop is reached, and the first one of a ghost bus that never started when its
    // first stop is departed.
    marks.push({ time: departs + seconds * 1000, place: !fix && position === 0 ? stop + around : stop - around })
    const departed = position > 0 && position < last ? departedTimes[position - 1] : undefined
    if (departed !== undefined) marks.push({ time: departs + departed * 1000, place: stop + around, stopPlace: stop })
  }
  const way: Mark[] = [from]
  for (const mark of marks) {
    // A time is never before the one before it: the way never runs back in time.
    if (mark.place > from.place) way.push({ ...mark, time: Math.max(mark.time, way.at(-1)!.time) })
  }
  return way
}

/**
 * A bus's way with its waits at stops. Its way to where a stop is departed runs from where the stop is reached,
 * or from its start when that is past there. From there it drives on at the speed of the stretch before to the
 * stop, or to its start when that is past the stop: a start of its own goes at the speed of the stretch after.
 * It waits there, and leaves in time to be where the stop is departed at its departed time, at the speed of the
 * stretch after. Where that leaves no time to wait, it drives steadily from one to the other.
 */
function withWaits(way: Mark[]): Knot[] {
  const speed = (from: Knot, to: Knot) => (to.place - from.place) / (to.time - from.time)
  const waited: Knot[] = [{ time: way[0].time, place: way[0].place }]
  for (let i = 1; i < way.length; i++) {
    const [before, to, next] = [way[i - 1], way[i], way[i + 1]]
    if (to.stopPlace !== undefined && next) {
      const speedAfter = speed(to, next)
      const speedBefore = i >= 2 ? speed(way[i - 2], before) : speedAfter
      const waitsAt = Math.max(to.stopPlace, before.place)
      const arrives = waitsAt > before.place ? before.time + (waitsAt - before.place) / speedBefore : before.time
      const leaves = to.time - (to.place - waitsAt) / speedAfter
      if (arrives < leaves) {
        if (waitsAt > before.place) waited.push({ time: arrives, place: waitsAt })
        waited.push({ time: leaves, place: waitsAt })
      }
    }
    waited.push({ time: to.time, place: to.place })
  }
  return waited
}

/**
 * Where a bus is along its line's path at `time`, in metres from the path's start as a stop's place is: where
 * its estimates put it. It drives at a steady speed between the points of its way, waits at a stop where its way
 * has it wait, and stays where its line's last stop is reached. A tracked bus with no stop times is on its latest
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
