import type { RouteLine } from '@ring/types'
import { placeAt, wayOf } from '../live/place.ts'
import type { PlacedDeparture } from '../live/place.ts'

/** How long a pin takes to get to where its bus's estimates put the bus, in ms: a new answer corrects it in this. */
const correctIn = 1_000

/** A glide, as an animation takes one: the places it goes through, and when, each as a share of how long it is. */
export interface Glide {
  places: number[]
  times: number[]
  /** How long it is, in seconds. */
  duration: number
}

/**
 * How a pin that is at `from` at `time` goes on: in a second to where its bus's estimates put the bus by then,
 * backwards if that is behind it, and from there with the bus to where its line's last stop is reached. `time`
 * is in ms.
 */
export function glideFrom(line: RouteLine, departure: PlacedDeparture, from: number, time: number): Glide {
  const joins = time + correctIn
  const way = [
    { time, place: from },
    { time: joins, place: placeAt(line, departure, joins) },
    ...wayOf(line, departure).filter((knot) => knot.time > joins),
  ]
  const length = way.at(-1)!.time - time
  return {
    places: way.map(({ place }) => place),
    times: way.map((knot) => (knot.time - time) / length),
    duration: length / 1000,
  }
}
