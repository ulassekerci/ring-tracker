import { LinePath } from '../data/line-path.ts'
import type { Line } from '../data/load.ts'
import type { Fix } from '../projection/projection.ts'

/** A vehicle within this of a line's road is on it, in metres. */
const onRoad = 80

/** A vehicle over this from a line's road is clear of it, in metres. */
const clearOf = 150

/**
 * Gri Ring Sabah and Gri Ring Akşam, by their ids. They drive one road, so a fix on it could never be on one
 * line's road alone: here the two count as one line.
 */
const gri = ['gray-day', 'gray-night']

/** The road a line drives away from a first stop. */
export interface Road {
  /** The line, or Gri Sabah and Gri Akşam. */
  lines: Line[]
  /**
   * The paths of its continuation sections there, each whole: the sections that have the stop, but for one
   * that ends at it. So at `doguYurtlar` Kırmızı counts and Sarı doesn't.
   */
  paths: LinePath[]
}

/**
 * The roads that `lines`, the lines of a service day, drive away from a first stop, for step 4 of the start
 * rule. There are none where the step doesn't run: where every line that passes the stop starts at it.
 *
 * A line passes a stop that one of its sections has. That is within 150 m of it on every line of `data/`.
 */
export function roadsFrom(firstStop: string, lines: Line[]): Road[] | undefined {
  const groups: Line[][] = []
  for (const line of lines) {
    const others = gri.includes(line.id) && groups.find(([first]) => gri.includes(first.id))
    if (others) others.push(line)
    else groups.push([line])
  }
  const roads = groups
    .map((group) => ({
      lines: group,
      paths: group
        .flatMap(({ sections }) => sections)
        .filter(({ stops }) => stops.slice(0, -1).includes(firstStop))
        .map(({ path }) => new LinePath([path])),
    }))
    .filter(({ paths }) => paths.length > 0)
  const passedBy = roads.some((road) => road.lines.every((line) => line.firstStop !== firstStop))
  return passedBy ? roads : undefined
}

/**
 * The road a fix is on, when it is on one and clear of every other: within 80 m of exactly one, and over
 * 150 m from each of the others. It is the plain distance to the road, wherever along it.
 */
export function roadTaken(roads: Road[], { lat, lng }: Fix): Road | undefined {
  const metres = roads.map(({ paths }) =>
    Math.min(...paths.flatMap((path) => path.passes([lng, lat], clearOf).map(({ distance }) => distance))),
  )
  const on = roads.filter((_, i) => metres[i] <= onRoad)
  const near = metres.filter((distance) => distance <= clearOf)
  return on.length === 1 && near.length === 1 ? on[0] : undefined
}
