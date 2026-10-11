import type { LiveDeparture, LiveUnstartedDeparture, RouteLine } from '@ring/types'

/**
 * A ghost bus the page can place: one that has its stop times, counted from its departure time. On a line
 * whose estimates don't show a ghost bus has none, and is no such one.
 */
export type GhostDeparture = LiveUnstartedDeparture & { state: 'ghostBus'; stopTimes: number[] }

export const isPlacedGhost = (departure: LiveDeparture): departure is GhostDeparture =>
  departure.state === 'ghostBus' && departure.stopTimes !== undefined

/** How long after a ghost bus's departure time `time` is, in seconds. `time` is in ms. */
const secondsAfter = (departure: GhostDeparture, time: number) => (time - Date.parse(departure.time)) / 1000

/**
 * The two stops a ghost bus is probably between at `time`, as their positions in its line's stop order: the
 * last stop whose range has ended, and the first after it whose range hasn't begun. Until a range has ended the
 * first is the line's first stop, and with none still to begin the second is the line's last. A range has ended
 * once its late end has passed. `time` is in ms.
 */
export function probablyBetween(line: RouteLine, departure: GhostDeparture, time: number): [from: number, to: number] {
  const after = secondsAfter(departure, time)
  const ranges = departure.ranges ?? []
  let from = 0
  ranges.forEach((range, position) => {
    if (range && range[1] <= after) from = position
  })
  const to = ranges.findIndex((range, position) => position > from && range !== null && range[0] > after)
  return [from, to < 0 ? line.stops.length - 1 : to]
}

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
