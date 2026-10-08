import { bearing } from '@turf/bearing'
import { distance } from '@turf/distance'
import type { DateTime } from 'luxon'
import type { Line, Pass, Position, Stop } from '../data/load.ts'

/** A vehicle within this of its line's first stop hasn't left it, in metres. */
const atFirstStop = 150

/** How far ahead the first fix may be placed, in metres. */
const firstAhead = 1500

/** How far behind `s` a fix may be placed, in metres. `s` stays where it was then. */
const behind = 50

/** How far ahead of `s` any fix may be placed, in metres. */
const ahead = 400

/** The speed that takes a fix further ahead than that when the last kept fix is old enough, in m/s. */
const topSpeed = 30

/** How many off-route fixes in a row widen the window. */
const widenAfter = 5

/** How far ahead a fix may be placed in the widened window, in metres. */
const widenedAhead = 3000

/** A fix this far from the fix before it has a heading, in metres. */
const headingFrom = 15

/** A pass counts for a fix with a heading when it heads this near the heading, in degrees. */
const headingWithin = 90

/** A fix is placed on a pass this near it, in metres. */
const passWithin = 15

/** With no pass that near, a fix is placed on the nearest pass this near it, in metres. */
const nearestWithin = 80

/** A fix, as the projection takes it. */
export interface Fix {
  time: DateTime
  lat: number
  lng: number
}

/** What the projection makes of one fix. */
export interface Projected {
  /** The trip's progress along its line's path after this fix, in metres. */
  s: number
  /** Whether the fix was kept. A fix that isn't is off-route, and doesn't move `s`. */
  kept: boolean
}

/**
 * Turns a trip's fixes into its progress `s` along its line's path, one fix at a time.
 *
 * The projection starts at the vehicle's last fix by the line's first stop. From there on `s` never
 * decreases.
 */
export class Projection {
  private readonly line: Line
  private readonly firstStop: Position
  /** Whether the vehicle has left the first stop. */
  private hasLeft = false
  private s = 0
  /** When the last kept fix came. */
  private keptAt?: DateTime
  /** How many fixes in a row have been off-route. */
  private offRoute = 0
  /** The fix before, kept or not. */
  private previous?: Fix

  /** `stops` are the stops of `data/`, where the line's first stop is drawn. */
  constructor(line: Line, stops: Record<string, Stop>) {
    this.line = line
    this.firstStop = point(stops[line.firstStop])
  }

  /**
   * Takes the vehicle's next fix. Fixes come in time order.
   *
   * Until the vehicle has left the first stop, each fix by it may be the last one there, so the projection
   * starts over at it.
   */
  add(fix: Fix): Projected {
    if (!this.hasLeft) {
      this.hasLeft = distance(point(fix), this.firstStop, { units: 'meters' }) > atFirstStop
      if (!this.hasLeft) this.startOver()
    }
    const pass = this.pick(fix)
    this.previous = fix
    // A pass beyond the window is where the path leaves it: the fix belongs further behind, or further ahead.
    if (!pass || pass.beyond) {
      this.offRoute++
      return { s: this.s, kept: false }
    }
    this.s = Math.max(this.s, pass.s)
    this.keptAt = fix.time
    this.offRoute = 0
    return { s: this.s, kept: true }
  }

  private startOver(): void {
    this.s = 0
    this.keptAt = undefined
    this.offRoute = 0
    this.previous = undefined
  }

  /**
   * The pass a fix is placed on: the earliest pass near it in the window that heads the way it moved, and the
   * earliest pass near it when none does. With no pass near it, the nearest pass that isn't too far.
   */
  private pick(fix: Fix): Pass | undefined {
    const { path } = this.line
    const window = { from: Math.max(0, this.s - behind), to: this.s + this.reach(fix) }
    const heading = this.heading(fix)
    const near = path.passes(point(fix), passWithin, window)
    const counting = near.filter(
      (pass) => heading === undefined || apart(path.bearingAt(pass.s), heading) < headingWithin,
    )
    return counting[0] ?? near[0] ?? nearest(path.passes(point(fix), nearestWithin, window))
  }

  /** The bearing of the move from the fix before to this one. A move too short for a heading gives none. */
  private heading(fix: Fix): number | undefined {
    if (!this.previous) return undefined
    const [from, to] = [point(this.previous), point(fix)]
    return distance(from, to, { units: 'meters' }) < headingFrom ? undefined : bearing(from, to)
  }

  /** How far ahead of `s` a fix may be placed, in metres. */
  private reach(fix: Fix): number {
    if (this.offRoute >= widenAfter) return widenedAhead
    if (!this.keptAt) return firstAhead
    return Math.max(ahead, topSpeed * fix.time.diff(this.keptAt).as('seconds'))
  }
}

const point = ({ lat, lng }: { lat: number; lng: number }): Position => [lng, lat]

/** The pass that comes nearest, and the earliest of them when two come as near. */
function nearest(passes: Pass[]): Pass | undefined {
  let nearest: Pass | undefined
  for (const pass of passes) if (!nearest || pass.distance < nearest.distance) nearest = pass
  return nearest
}

/** The angle between two bearings, in degrees. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
