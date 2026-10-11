import type { Pace } from './pace.ts'
import type { PastFix, PastPassage, Profile, Spread } from './profile.ts'

/**
 * What one fix of a tracked trip says of the stops of its line's stop order: the arrival estimates counted from
 * it. The replay scores them, and the backend serves the ones of a trip's latest fix.
 */
export interface TrackedEstimates {
  /** The vehicle's pace at the fix. */
  pace: number
  /**
   * When the trip is likely to reach each stop, in seconds after its departure time. A stop it is past has the
   * fix's time.
   */
  stopTimes: number[]
  /**
   * What the range at each stop is built from. None at a stop that isn't ahead of the trip's latest known stop
   * passage, and none where too few past trips have a time.
   */
  spreads: (Spread | undefined)[]
}

/**
 * The estimates of a tracked trip counted from one of its fixes. `passages` are the trip's, and what is known of
 * them at the fix is what its times up to the fix say. `pace` is its vehicle's, which reads the same way.
 */
export function trackedEstimates(
  profile: Profile,
  pace: Pace,
  passages: PastPassage[],
  fix: PastFix,
): TrackedEstimates {
  const paceThen = pace.at(fix.after)
  return {
    pace: paceThen,
    stopTimes: profile.estimatesFrom(fix, paceThen),
    spreads: profile.spreadsFrom(passages, fix.after),
  }
}
