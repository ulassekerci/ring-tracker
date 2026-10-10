import type { Position, RouteLine, RouteSection } from '@ring/types'
import { along } from '@turf/along'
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

/** What is left of a line's path from a place on it: each section's part in turn, with the section's colour. */
export interface RouteLeft {
  type: 'FeatureCollection'
  features: (Path & { properties: { color: string } })[]
}

const metres = { units: 'meters' } as const

/** Each line's stretches, measured once: the route data is the same for as long as the page is open. */
const measured = new WeakMap<RouteLine, Stretch[]>()

/** A line's sections that have a path, in the order they are driven. The line's path is theirs joined. */
function stretchesOf(line: RouteLine): Stretch[] {
  let stretches = measured.get(line)
  if (!stretches) {
    let start = 0
    stretches = line.sections.flatMap((section) => {
      if (section.path.length < 2) return []
      const path: Path = {
        type: 'Feature',
        properties: null,
        geometry: { type: 'LineString', coordinates: section.path },
      }
      const end = start + length(path, metres)
      const stretch = { section, path, start, end }
      start = end
      return [stretch]
    })
    measured.set(line, stretches)
  }
  return stretches
}

/**
 * Where a place along a line's path is on the map. `place` is in metres from the path's start, as a stop's
 * is. A line with no path has no point to give.
 */
export function pointAt(line: RouteLine, place: number): PathPoint | undefined {
  const stretches = stretchesOf(line)
  const on = stretches.find(({ end }) => place < end) ?? stretches[stretches.length - 1]
  if (!on) return undefined
  const reach = on.end - on.start
  const at = Math.min(Math.max(place - on.start, 0), reach)
  const point = (at: number) => along(on.path, Math.min(Math.max(at, 0), reach), metres).geometry.coordinates
  const [lng, lat] = point(at)
  return {
    lng,
    lat,
    heading: bearing(point(at - directionReach), point(at + directionReach)),
    section: on.section,
  }
}

/**
 * What is left of a line's path from `place` to its end. `place` is in metres from the path's start, as a
 * stop's is.
 */
export function routeLeft(line: RouteLine, place: number): RouteLeft {
  return {
    type: 'FeatureCollection',
    features: stretchesOf(line)
      // A section's last metre is no line to draw.
      .filter(({ end }) => end > place + 1)
      .map(({ section, path, start }) => {
        // To a section's end, wherever turf's sum of its pieces puts that.
        const { coordinates } = lineSliceAlong(path, Math.max(place - start, 0), Infinity, metres).geometry
        return {
          type: 'Feature',
          properties: { color: section.color },
          geometry: { type: 'LineString', coordinates: coordinates as Position[] },
        }
      }),
  }
}
