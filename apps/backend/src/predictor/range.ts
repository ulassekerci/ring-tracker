import type { Profile, Spread } from './profile.ts'

/** How far each side of a range is scaled: the one before its estimate, and the one after it. */
export interface Factors {
  low: number
  high: number
}

/**
 * Something of estimates by their horizon: of those that put the stop up to 10 min ahead, and of those that put
 * it beyond.
 */
export interface ByHorizon<T> {
  upTo10Min: T
  beyond: T
}

/** One of the two horizons. */
export type Horizon = keyof ByHorizon<unknown>

/** Something of estimates by the bus they are of: a ghost bus, and a tracked bus. */
export interface ByBus<T> {
  ghost: T
  tracked: T
}

/** An estimate is beyond the first horizon when it puts the stop more than this far ahead, in seconds. */
const horizon = 10 * 60

/**
 * The horizon of an estimate that puts a stop this many seconds ahead. A tracked bus's is counted from the fix
 * the estimate is made from. A ghost bus's is counted from its departure time, not from now: a stop its profile
 * puts 15 min into the trip is beyond 10 min for the whole trip.
 */
export const horizonOf = (ahead: number): Horizon => (ahead <= horizon ? 'upTo10Min' : 'beyond')

/**
 * The stretch of time a vehicle, tracked or a ghost bus, will most likely reach a stop in: its two ends, in
 * seconds on the clock its estimate is on.
 */
export interface Range {
  from: number
  to: number
}

/**
 * The range of one estimate, built outward from it: each side of the spread, scaled by its factor and
 * stretched by the pace the estimate was made at. It never starts before the time it is asked for at, and never
 * ends before the estimate. One that ends before that time has ended, and only its end is to be read.
 */
export function rangeOf({
  estimate,
  spread,
  factors,
  pace = 1,
  now,
}: {
  /** In seconds, on any clock. */
  estimate: number
  spread: Spread
  factors: Factors
  /** A tracked bus's pace. A ghost bus has none. */
  pace?: number
  /** The time the range is asked for at, in seconds on the estimate's clock. */
  now: number
}): Range {
  return {
    from: Math.max(now, estimate - pace * factors.low * spread.low),
    to: Math.max(estimate, estimate + pace * factors.high * spread.high),
  }
}

/**
 * A ghost bus's range at each stop of its line's stop order, in seconds after its departure time, as it is at
 * that time: each built around the profile's median time to the stop, with the factors of the horizon that
 * time is in. None at a stop too few past trips have a time at.
 */
export function ghostRanges(profile: Profile, factors: ByHorizon<Factors>): (Range | undefined)[] {
  return profile.spreads().map((spread, position) => {
    if (!spread) return undefined
    const estimate = profile.toStop(position)
    return rangeOf({ estimate, spread, factors: factors[horizonOf(estimate)], now: 0 })
  })
}
