import type { LiveDeparture, LiveLostDeparture, LiveUnstartedDeparture, RouteLine } from '@ring/types'

/**
 * A ghost bus the page can place: one that has its stop times, counted from its departure time, or from its
 * last fix for one that lost its tracking. On a line whose estimates don't show a ghost bus has none, and is no
 * such one.
 */
export type GhostDeparture = (LiveUnstartedDeparture | LiveLostDeparture) & { state: 'ghostBus'; stopTimes: number[] }

export const isPlacedGhost = (departure: LiveDeparture): departure is GhostDeparture =>
  departure.state === 'ghostBus' && departure.stopTimes !== undefined

/** How long after a ghost bus's departure time `time` is, in seconds. `time` is in ms. */
const secondsAfter = (departure: GhostDeparture, time: number) => (time - Date.parse(departure.time)) / 1000

/**
 * A ghost bus's next stop at `time`, as its position in its line's stop order: the first stop a rider can board
 * whose likely time hasn't passed, or the last such stop once none is left. A rider can't board at a trip's
 * end. `time` is in ms.
 */
export function nextStopOf(line: RouteLine, departure: GhostDeparture, time: number): number {
  const after = secondsAfter(departure, time)
  const end = line.stops.length - 1
  const next = departure.stopTimes.findIndex((seconds, position) => position < end && seconds > after)
  return next < 0 ? end - 1 : next
}
