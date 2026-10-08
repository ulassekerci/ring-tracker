import { bearing } from '@turf/bearing'
import { distance } from '@turf/distance'
import type { Position } from './geojson.ts'
import type { LinePath, Pass } from './line-path.ts'

/** A path passes a stop where it comes this near it, in metres. */
const passWithin = 60

/** Stretches of a path that come near a stop are one pass when they are this near each other, in metres. */
const passGap = 150

/** A stop drawn this near the road line is on neither side of it, in metres. */
const onRoadLine = 1.5

/**
 * Where each stop of a line's stop order sits along the line's path, in metres from its start: one place for
 * each position of `stops`, which holds where each stop is drawn. `fail` fails the load, given the position
 * of a stop that can't be placed: one the path doesn't pass after the stop before it, a first stop the path
 * doesn't start at, or a last stop it doesn't end at.
 *
 * - The first stop sits where the path starts, and the last where it ends.
 * - A stop between them sits on the first pass after the stop before it that has it on the right-hand side of
 *   travel, and on the first pass after the stop before it when no pass does.
 */
export function placeStops(path: LinePath, stops: Position[], fail: (position: number) => never): number[] {
  const places: number[] = []
  stops.forEach((stop, i) => {
    if (i === 0 || i === stops.length - 1) {
      const [end, place] = i === 0 ? [path.coordinates[0], 0] : [path.coordinates.at(-1)!, path.length]
      places.push(distance(stop, end, { units: 'meters' }) <= passWithin ? place : fail(i))
      return
    }
    const after = path.passes(stop, passWithin, { gap: passGap }).filter((pass) => pass.s >= places[i - 1])
    const pass = after.find((pass) => onRight(path, pass, stop)) ?? after[0] ?? fail(i)
    places.push(pass.s)
  })
  return places
}

/** Whether a path has a stop on the right-hand side of travel where it passes it. */
function onRight(path: LinePath, pass: Pass, stop: Position): boolean {
  const turn = (bearing(path.pointAt(pass.s), stop) - path.bearingAt(pass.s) + 360) % 360
  return pass.distance > onRoadLine && turn > 0 && turn < 180
}
