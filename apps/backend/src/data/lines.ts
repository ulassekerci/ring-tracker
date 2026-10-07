import { DataError } from './files.ts'
import type { Value } from './files.ts'
import type { Path } from './geojson.ts'

/** One colored part of a line's path, with its own ordered stops. */
export interface Section {
  name: string
  color: string
  path: Path
  /** Stop ids, in the order the section passes them. */
  stops: string[]
  /**
   * Where a vehicle is heading from each stop of `stops`, as a stop id. Set only at a stop the section passes
   * twice, and null everywhere else.
   */
  headsigns: (string | null)[]
}

export interface Line {
  id: string
  name: string
  sections: Section[]
  /** The line's stop order: its sections' stops joined, the stop where two sections meet counted once. */
  stops: string[]
  firstStop: string
  /** The stop a start confirms at. */
  thirdStop: string
  /** The stretch around a departure time a start can be matched to the departure in, in seconds. */
  window: { before: number; after: number }
}

/** A window from `before` min before a departure time to `after` min after it. */
const minutes = (before: number, after: number): Line['window'] => ({
  before: before * 60,
  after: after * 60,
})

/** Each line's window by its id. Fixed here, not in `data/`. `data/README.md` shows the same table. */
const windows: Record<string, Line['window']> = {
  'yellow-red': minutes(3, 10),
  'gray-day': minutes(3, 20),
  'gray-night': minutes(3, 20),
  brown: minutes(3, 10),
  purple: minutes(3, 15),
  blue: minutes(3, 15),
}

/**
 * Reads `lines.json`. `stops` is what `stops.json` holds, and `readPath` loads a section's path from the name
 * of its file in `geojson/`.
 */
export function readLines(
  file: Value,
  stops: Record<string, unknown>,
  readPath: (geojson: string) => Path,
): Line[] {
  const ids: string[] = []
  return file
    .get('lines')
    .list()
    .map((line) => {
      const id = line.get('id').text()
      if (ids.includes(id)) line.get('id').fail(`"${id}" is the id of an earlier line too`)
      ids.push(id)
      if (!Object.hasOwn(windows, id)) {
        line.get('id').fail(`the line "${id}" has no window in apps/backend/src/data/lines.ts`)
      }
      const fail = (problem: string): never => {
        throw new DataError(file.file, `line "${id}": ${problem}`)
      }

      const sections = line
        .get('sections')
        .list()
        .map((section) => readSection(section, stops, readPath))
      sections.slice(1).forEach((section, i) => {
        const before = sections[i]
        const [start, end] = [section.stops[0], before.stops.at(-1)]
        if (start !== end) {
          fail(`section "${section.name}" starts at "${start}", not at "${end}", where "${before.name}" ends`)
        }
      })
      const lineStops = sections.flatMap((section, i) => (i === 0 ? section.stops : section.stops.slice(1)))
      if (lineStops.length < 3) fail(`it has ${lineStops.length} stops, and needs at least 3`)

      return {
        id,
        name: line.get('name').text(),
        sections,
        stops: lineStops,
        firstStop: lineStops[0],
        thirdStop: lineStops[2],
        window: windows[id],
      }
    })
}

function readSection(
  section: Value,
  stops: Record<string, unknown>,
  readPath: (geojson: string) => Path,
): Section {
  const name = section.get('name').text()
  const fail = (problem: string): never => {
    throw new DataError(section.file, `section "${name}": ${problem}`)
  }
  const sectionStops = section
    .get('stops')
    .list()
    .map((stop) => {
      const id = stop.text()
      return Object.hasOwn(stops, id) ? id : stop.fail(`"${id}" isn't a stop of stops.json`)
    })
  const listed = section.has('headsigns')
    ? section
        .get('headsigns')
        .list()
        .map((headsign) => headsign.text())
    : []
  return {
    name,
    color: section.get('color').text(),
    path: readPath(section.get('geojson').text()),
    stops: sectionStops,
    headsigns: placeHeadsigns(sectionStops, listed, fail),
  }
}

/**
 * Gives each stop passage of a section its headsign: the first of the section's headsigns after it, and only
 * at a stop the section passes twice. The section's last stop is where a trip ends or the next section
 * begins, so it isn't a stop passage of this section's to board at, and doesn't count as a second pass.
 *
 * `listed` is the section's headsigns as its file lists them, and `fail` fails the load, naming the section.
 */
function placeHeadsigns(
  stops: string[],
  listed: string[],
  fail: (problem: string) => never,
): (string | null)[] {
  const last = stops.length - 1
  for (const headsign of listed) {
    if (!stops.includes(headsign)) fail(`the headsign "${headsign}" isn't one of the section's stops`)
  }
  if (listed.length > 0 && listed.at(-1) !== stops[last]) {
    fail(`its headsigns end with "${listed.at(-1)}", not with its last stop, "${stops[last]}"`)
  }
  // Each headsign sits at the first of its stop's positions after the headsign before it, and the last one
  // at the section's last stop.
  const positions: number[] = []
  listed.forEach((headsign, i) => {
    const position = i === listed.length - 1 ? last : stops.indexOf(headsign, (positions.at(-1) ?? 0) + 1)
    const before = i === 0 ? "the section's first stop" : `"${listed[i - 1]}" in the section's stops`
    if (position <= (positions.at(-1) ?? 0)) fail(`the headsign "${headsign}" doesn't come after ${before}`)
    positions.push(position)
  })

  const headsigns: (string | null)[] = stops.map(() => null)
  const boardable = stops.slice(0, last)
  for (const stop of new Set(boardable)) {
    const passages = boardable.flatMap((other, i) => (other === stop ? [i] : []))
    if (passages.length < 2) continue
    const passes = `it passes "${stop}" more than once`
    if (listed.length === 0) fail(`${passes} and has no headsigns`)

    passages.forEach((passage, nth) => {
      // There is always one: the last headsign sits after every stop passage a rider can board at.
      const headsign = listed[positions.findIndex((position) => position > passage)]
      const same = passages.slice(0, nth).findIndex((earlier) => headsigns[earlier] === headsign)
      if (same !== -1) {
        const both = `its ${ordinal(same + 1)} and ${ordinal(nth + 1)} stop passages there`
        fail(`${passes}, and ${both} would both get the headsign "${headsign}"`)
      }
      headsigns[passage] = headsign
    })
  }
  return headsigns
}

const ordinal = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`
