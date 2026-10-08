import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { along } from '@turf/along'
import { bearing } from '@turf/bearing'
import { distance } from '@turf/distance'
import { length } from '@turf/length'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { afterEach, expect, test } from 'vitest'
import { loadData } from './load.ts'
import type { Data, Line, Path, Position } from './load.ts'

// The files as committed.
const committed = join(import.meta.dirname, '../../../../data')
const data = loadData()

const copies: string[] = []

afterEach(() => {
  for (const copy of copies.splice(0)) rmSync(copy, { recursive: true })
})

/** Loads a copy of `data/` as committed, with one stop drawn somewhere else. */
function withStopAt(stop: string, [lng, lat]: Position): Data {
  const dir = mkdtempSync(join(tmpdir(), 'ring-data-'))
  copies.push(dir)
  cpSync(committed, dir, { recursive: true })
  const stops = JSON.parse(readFileSync(join(dir, 'stops.json'), 'utf8'))
  Object.assign(stops[stop], { lat, lng })
  writeFileSync(join(dir, 'stops.json'), JSON.stringify(stops))
  return loadData(dir)
}

const line = (id: string, from: Data = data) => from.lines.find((line) => line.id === id)!

/** The places of a stop on a line, one for each of its positions in the stop order. */
const placesOf = ({ stops, places }: Line, stop: string) => places.filter((_, i) => stops[i] === stop)

/** The point turf finds `s` metres along a line's path. */
const pointAt = ({ path }: Line, s: number) =>
  along({ type: 'LineString', coordinates: path.coordinates }, s, { units: 'meters' })

/** How far a stop is drawn from the point `s` metres along a line's path, in metres. */
function offPath(line: Line, s: number, stop: string, from: Data = data): number {
  const { lat, lng } = from.stops[stop]
  return distance(pointAt(line, s), [lng, lat], { units: 'meters' })
}

/** The side of travel a stop is drawn on, `s` metres along a line's path, by turf's bearings. */
function sideOf(line: Line, s: number, stop: string, from: Data = data): 'left' | 'right' {
  const { lat, lng } = from.stops[stop]
  const travel = bearing(pointAt(line, s - 5), pointAt(line, s + 5))
  const turn = (bearing(pointAt(line, s), [lng, lat]) - travel + 360) % 360
  return turn < 180 ? 'right' : 'left'
}

/**
 * Whether a place is about `expected` metres along. `expected` is in the metres of the out-and-back research,
 * which run up to 0.6% short of turf's.
 */
const about = (place: number, expected: number) => Math.abs(place - expected) < expected / 100

/** How long turf measures a section's path, in metres. */
const metres = (path: Path) => length(path, { units: 'meters' })

test("a line's path is its sections' paths joined in order", () => {
  const { path, sections } = line('yellow-red')
  const [yellow, red] = sections.map((section) => section.path.geometry.coordinates)

  // Kırmızı Ring starts on the point Sarı Ring ends on, and the line's path holds that point once.
  expect(path.coordinates).toEqual([...yellow, ...red.slice(1)])
  expect(path.length).toBeCloseTo(metres(sections[0].path) + metres(sections[1].path), 6)
  expect(Math.round(path.length / 100)).toBe(126)
})

test('a stop has one place for each of its positions in the stop order, each where the path passes it', () => {
  for (const each of data.lines) {
    expect(each.places).toHaveLength(each.stops.length)
    each.stops.forEach((stop, i) => {
      // Every stop is drawn within 8 m of its road line.
      expect(offPath(each, each.places[i], stop)).toBeLessThan(10)
      if (i > 0) expect(each.places[i]).toBeGreaterThanOrEqual(each.places[i - 1])
    })
  }
})

test('a stop a line passes twice has two places: Gri Ring Sabah passes iibf 5.8 km and 10.6 km along', () => {
  const [first, second] = placesOf(line('gray-day'), 'iibf')

  expect(about(first, 5812)).toBe(true)
  expect(about(second, 10584)).toBe(true)
  expect(placesOf(line('gray-day'), 'iibf')).toHaveLength(2)
})

test("a line's first stop sits where its path starts, and its last stop where the path ends", () => {
  for (const { places, path } of data.lines) {
    expect(places[0]).toBe(0)
    expect(places.at(-1)).toBe(path.length)
  }
})

test('havacilik sits on the way back on every line, with the stop on its right-hand side', () => {
  // Where the out-and-back research found the way back passes it. Each line passes it on the way out too,
  // about 300 m earlier, with the stop on its left.
  const wayBack: Record<string, number[]> = {
    'yellow-red': [3324],
    blue: [5373],
    purple: [7753],
    'gray-day': [3324, 13617],
    'gray-night': [3324, 12516],
  }
  for (const [id, expected] of Object.entries(wayBack)) {
    const places = placesOf(line(id), 'havacilik')

    expect(places).toHaveLength(expected.length)
    places.forEach((place, i) => {
      expect(about(place, expected[i])).toBe(true)
      expect(sideOf(line(id), place, 'havacilik')).toBe('right')
    })
  }
  expect(line('brown').stops).not.toContain('havacilik')
})

test('a stop drawn within 1.5 m of the road line is on neither side of it, so it sits on the first pass', () => {
  // Sarı Ring draws its way out and its way back as one road line by havacilik, which is drawn 5.5 m from it.
  const stop: Position = [data.stops.havacilik.lng, data.stops.havacilik.lat]
  const road = nearestPointOnLine(line('yellow-red').sections[0].path, stop, { units: 'meters' })
  expect(road.properties.dist).toBeCloseTo(5.5, 0)
  const [roadLng, roadLat] = road.geometry.coordinates
  /** Where havacilik would be drawn `metres` from the road line, on the side it is on. */
  const drawn = (metres: number): Position => {
    const share = metres / road.properties.dist
    return [roadLng + (stop[0] - roadLng) * share, roadLat + (stop[1] - roadLat) * share]
  }
  const placeWhenDrawn = (metres: number) => {
    const moved = withStopAt('havacilik', drawn(metres))
    return placesOf(line('yellow-red', moved), 'havacilik')[0]
  }

  expect(about(placeWhenDrawn(3), 3324)).toBe(true)
  // The way out passes it first, 3,023 m along.
  expect(about(placeWhenDrawn(1), 3023)).toBe(true)
})
