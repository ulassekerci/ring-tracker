import { Numbers } from './numbers.ts'
import { percentileAcross } from './percentile.ts'
import type { Spread } from './profile.ts'
import type { Factors } from './range.ts'

/** A fitted factor makes its end of the range miss this share of arrivals. */
const misses = 0.1

/**
 * How the arrivals of some scored estimates fell against the sides of their ranges, which is what the range's
 * factors are fitted on. An estimate at a stop with no spread has no range, and isn't one of them.
 */
export class Arrivals {
  /** How many estimates. */
  estimates = 0
  /** How many trips they are of. */
  trips = 0
  /** The trip of the last one. */
  private last?: object
  /** Of each arrival before its estimate, how many times the low side of its range before it. */
  private readonly early = new Numbers()
  /** Of each arrival after its estimate, how many times the high side of its range after it. */
  private readonly late = new Numbers()
  /** How many arrivals came before an estimate whose low side is 0 wide, and after one whose high side is. */
  private readonly beyondNoSide = { low: 0, high: 0 }

  /**
   * One more estimate of a trip, whose estimates are added one after the other: how long after it the arrival
   * was, in seconds and under 0 for one before it, the spread its range is built from, and the pace it was
   * made at.
   */
  add(trip: object, after: number, spread: Spread, pace = 1) {
    this.estimates++
    if (trip !== this.last) this.trips++
    this.last = trip
    if (after === 0) return
    const [side, sides] = after < 0 ? (['low', this.early] as const) : (['high', this.late] as const)
    const wide = pace * spread[side]
    // No factor makes a side that is 0 wide take an arrival in.
    if (wide > 0) sides.push(Math.abs(after) / wide)
    else this.beyondNoSide[side]++
  }

  /** How many of the arrivals are inside their ranges with these factors. Nothing is added after. */
  inside(factors: Factors): number {
    const outside = above(this.early.sortedLists(), factors.low) + above(this.late.sortedLists(), factors.high)
    return this.estimates - this.beyondNoSide.low - this.beyondNoSide.high - outside
  }

  /**
   * The factors fitted on the arrivals of several of these as one: each makes its end of the range miss one
   * arrival in ten, of those a factor could take in. An arrival on the other side of its estimate is inside
   * that end whatever the factor, so a factor is never under 0. With no arrivals both are 1.
   */
  static factors(arrivals: Arrivals[]): Factors {
    const factor = (side: 'low' | 'high') => {
      const onThisSide = arrivals.flatMap((some) => (side === 'low' ? some.early : some.late).sortedLists())
      const fittedOn = arrivals.reduce((sum, some) => sum + some.estimates - some.beyondNoSide[side], 0)
      // An arrival that is on time or on the other side of its estimate counts as 0 times this side.
      const others = onThisSide.reduce((rest, list) => rest - list.length, fittedOn)
      return fittedOn > 0 ? percentileAcross(onThisSide, 1 - misses, others) : 1
    }
    return { low: factor('low'), high: factor('high') }
  }
}

/** How many numbers of some lists, each in its order, are above one. */
function above(lists: Float64Array[], number: number): number {
  let count = 0
  for (const sorted of lists) {
    let [from, to] = [0, sorted.length]
    while (from < to) {
      const middle = (from + to) >> 1
      if (sorted[middle] > number) to = middle
      else from = middle + 1
    }
    count += sorted.length - from
  }
  return count
}
