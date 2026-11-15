import type { Position, RouteLine, RouteSection } from '@ring/types'
import { bearing } from '@turf/bearing'
import { length } from '@turf/length'
import { lineSliceAlong } from '@turf/line-slice-along'

/** How far to each side of a place the path's direction is read, in metres. */
const directionReach = 5

/** A section's path, as turf takes one. */
interface Path {
  type: 'Feature'
  properties: { color: string } | null
  geometry: { type: 'LineString'; coordinates: Position[] }
}

/** A section as it lies along its line's path: from `start` to `end`, in metres from the path's first point. */
interface Stretch {
  section: RouteSection
  path: Path
  start: number
  end: number
  /** How far along the section each point of its path is, in metres. */
  marks: number[]
}

/** A place along a line's path, on the map. */
export interface PathPoint {
  lng: number
  lat: number
  /** Which way the path runs there, in degrees clockwise from north. */
  heading: number
  /** The section the place is on. */
  section: RouteSection
}

/** What is left of a section's path from a place on it, as the line the map draws, with the section's colour. */
export type RouteLeft = Path & { properties: { color: string } }

const metres = { units: 'meters' } as const

/** Each line's stretches, measured once: the route data is the same for as long as the page is open. */
const measured = new WeakMap<RouteLine, Stretch[]>()

const pathOf = (coordinates: Position[]): Path => ({
  type: 'Feature',
  properties: null,
  geometry: { type: 'LineString', coordinates },
})

/** A line's sections that have a path, in the order they are driven. The line's path is theirs joined. */
function stretchesOf(line: RouteLine): Stretch[] {
  let stretches = measured.get(line)
  if (!stretches) {
    let start = 0
    stretches = line.sections.flatMap((section) => {
      if (section.path.length < 2) return []
      const path = pathOf(section.path)
      const marks = [0]
      for (let point = 1; point < section.path.length; point++) {
        marks.push(marks[point - 1] + length(pathOf(section.path.slice(point - 1, point + 1)), metres))
      }
      const end = start + marks[marks.length - 1]
      const stretch = { section, path, start, end, marks }
      start = end
      return [stretch]
    })
    measured.set(line, stretches)
  }
  return stretches
}

/** The stretch a place along a line's path is on. A place past the path's end is on the last one. */
function stretchAt(line: RouteLine, place: number): Stretch | undefined {
  const stretches = stretchesOf(line)
  return stretches.find(({ end }) => place < end) ?? stretches[stretches.length - 1]
}

/**
 * The point `at` metres along a stretch, on the straight line between the two points of its path around it.
 * A gliding pin asks for one on every frame, so it is found from the stretch's marks and nothing is measured.
 */
function pointOn({ path, marks }: Stretch, at: number): Position {
  let before = 0
  let after = marks.length - 1
  while (after - before > 1) {
    const middle = (before + after) >> 1
    if (marks[middle] <= at) before = middle
    else after = middle
  }
  const [from, to] = [path.geometry.coordinates[before], path.geometry.coordinates[after]]
  const share = (at - marks[before]) / (marks[after] - marks[before] || 1)
  return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]
}

/**
 * Where a place along a line's path is on the map. `place` is in metres from the path's start, as a stop's
 * is. A line with no path has no point to give.
 */
export function pointAt(line: RouteLine, place: number): PathPoint | undefined {
  const on = stretchAt(line, place)
  if (!on) return undefined
  const reach = on.end - on.start
  const at = Math.min(Math.max(place - on.start, 0), reach)
  const point = (at: number) => pointOn(on, Math.min(Math.max(at, 0), reach))
  const [lng, lat] = point(at)
  return {
    lng,
    lat,
    heading: bearing(point(at - directionReach), point(at + directionReach)),
    section: on.section,
  }
}

/**
 * What is left of the section `place` is on, from `place` to the section's end: none in its last metre. The
 * sections after it aren't drawn. `place` is in metres from the line's path's start, as a stop's is.
 */
export function routeLeft(line: RouteLine, place: number): RouteLeft | undefined {
  const on = stretchAt(line, place)
  if (!on || on.end <= place + 1) return undefined
  // To the section's end, wherever turf's sum of its pieces puts that.
  const { coordinates } = lineSliceAlong(on.path, Math.max(place - on.start, 0), Infinity, metres).geometry
  return {
    type: 'Feature',
    properties: { color: on.section.color },
    geometry: { type: 'LineString', coordinates: coordinates as Position[] },
  }
}
