import { around } from '../trips/passages.ts'
import { percentile } from './percentile.ts'
import type { PastFix, PastPassage, Profile } from './profile.ts'
import type { Range } from './range.ts'

/** A waiting bus's departed time is read from at least this many past trips that waited longer. */
const fewestLonger = 5

/** It is when they departed by this percentile of how long they took. */
const longerShare = 0.7

/** With fewer, the pin departs the stop this long past the fix, in seconds. */
const holdsFor = 10

/** A tracked trip's latest fix, its time counted from its departure time, with its speed where it has one. */
export type FixWithSpeed = PastFix & {
  /** In whole km/h, as upstream gives it. */
  speed?: number
}

/**
 * A tracked trip's estimates from its latest fix, in seconds after its departure time: a stop time and a range
 * for each stop of its line's stop order, and a departed time for each stop but the first and the last.
 */
export interface FixEstimates {
  stopTimes: number[]
  departedTimes: number[]
  ranges: (Range | undefined)[]
}

/**
 * A tracked trip's estimates as its latest fix has them when the fix shows the bus waiting at a stop: when it
 * departs that stop comes from how long the past trips that had already waited this long went on waiting, and
 * every stop after it moves by as much, its range too. `estimates` are those its profile gives from the fix,
 * which a fix that shows no waiting keeps.
 *
 * The bus has been at the stop since its own reached time there, or since the fix where it has none yet. Of the
 * profile's trips, those that took longer than that through the stop's 80 m count: it departs at its reached time
 * plus their 70th percentile. The pace doesn't stretch it. With fewer than 5 of them, its pin departs 10 s past
 * the fix, from where it waits, and the departed time is when it is 40 m past the stop, at the speed of the
 * stretch after: never earlier than `estimates` have it.
 *
 * `places` are where the line's stops are along its path, and `passages` the trip's stop passages so far.
 */
export function afterWaiting(
  profile: Profile,
  places: number[],
  passages: PastPassage[],
  fix: FixWithSpeed,
  estimates: FixEstimates,
): FixEstimates {
  const position = stopWaitedAt(places, fix)
  if (position === undefined) return estimates
  const reached = passages.find((passage) => passage.position === position)?.reached ?? fix.after
  const waitedLonger = profile.waitsAt(position).filter((took) => took > fix.after - reached)
  const byProfile = estimates.departedTimes[position - 1]
  const departs =
    waitedLonger.length >= fewestLonger
      ? reached + percentile(waitedLonger, longerShare)
      : Math.max(byProfile, fix.after + holdsFor + toDepartedMark(places, position, fix, estimates))
  const moved = departs - byProfile
  return {
    stopTimes: estimates.stopTimes.map((time, i) => (i > position ? time + moved : time)),
    departedTimes: estimates.departedTimes.map((time, i) => (i + 1 >= position ? time + moved : time)),
    // A range never starts before the fix.
    ranges: estimates.ranges.map((range, i) =>
      range && i > position ? { from: Math.max(fix.after, range.from + moved), to: range.to + moved } : range,
    ),
  }
}

/**
 * The stop of a line's stop order that a fix shows its bus waiting at, by its position: a stop but the first and
 * the last whose 80 m along the path the fix is in, before where the stop is departed, at a speed of exactly 0.
 * None for a fix with no speed.
 */
function stopWaitedAt(places: number[], { s, speed }: FixWithSpeed): number | undefined {
  if (speed !== 0) return undefined
  // A line's stops are at least 80 m apart, so no two stops' 80 m overlap.
  const position = places.findIndex((place) => place - around <= s && s < place + around)
  return position > 0 && position < places.length - 1 ? position : undefined
}

/**
 * How long a pin waiting at the stop at a position takes to where the stop is departed, 40 m past it, at the
 * speed of the stretch after it as `estimates` have it: from there to where the next stop is reached. It waits on
 * the stop, or where the fix is when that is past it. None on a stretch with no length or no time.
 */
function toDepartedMark(
  places: number[],
  position: number,
  fix: FixWithSpeed,
  { stopTimes, departedTimes }: FixEstimates,
): number {
  const departedMark = places[position] + around
  const metres = places[position + 1] - around - departedMark
  const took = stopTimes[position + 1] - departedTimes[position - 1]
  const waitsAt = Math.max(places[position], fix.s)
  return metres > 0 && took > 0 ? ((departedMark - waitsAt) * took) / metres : 0
}
