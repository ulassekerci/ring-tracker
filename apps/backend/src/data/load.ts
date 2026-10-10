import { join } from 'node:path'
import { readJson } from './files.ts'
import type { Value } from './files.ts'
import { readPath, readPolygon } from './geojson.ts'
import type { Polygon } from './geojson.ts'
import { readLines } from './lines.ts'
import type { Line } from './lines.ts'
import { readSchedule } from './schedule.ts'
import type { ServiceDay } from './schedule.ts'

export { DataError } from './files.ts'
export type { Path, Polygon, Position } from './geojson.ts'
export type { LinePath, Pass } from './line-path.ts'
export type { Line, Section } from './lines.ts'
export type { Departure, NoTimetable, ServiceDay } from './schedule.ts'
export { dayAfter, dayBefore, daysBefore, serviceDayOf, ServiceTime } from './service-time.ts'

/** `data/` at the repo root. */
const dataDir = join(import.meta.dirname, '../../../../data')

export interface Stop {
  name: string
  lat: number
  lng: number
  /** What upstream calls the stop. */
  address?: string
}

export interface Vehicle {
  plate: string
  doors: number
  brand: string
  model: string
}

/** Everything `data/` holds, loaded and checked. */
export interface Data {
  lines: Line[]
  /** Stop id to stop. */
  stops: Record<string, Stop>
  vehicles: Vehicle[]
  campus: Polygon
  garage: Polygon
  /** Which timetable a service day has, given as the date it starts on, YYYY-MM-DD. */
  serviceDay(date: string): ServiceDay
}

/**
 * Reads `data/` and checks it. A file that can't be loaded throws a `DataError` that names the file and what
 * is wrong.
 */
export function loadData(dir = dataDir): Data {
  const stops = readStops(readJson(dir, 'stops.json'))
  const lines = readLines(readJson(dir, 'lines.json'), stops, (geojson) =>
    readPath(readJson(dir, `geojson/${geojson}`)),
  )
  return {
    lines,
    stops,
    vehicles: readVehicles(readJson(dir, 'vehicles.json')),
    campus: readPolygon(readJson(dir, 'geojson/polygons/campus.geojson')),
    garage: readPolygon(readJson(dir, 'geojson/polygons/garage.geojson')),
    serviceDay: readSchedule(readJson(dir, 'schedule.json'), readJson(dir, 'semesters.json'), lines),
  }
}

function readStops(file: Value): Record<string, Stop> {
  return Object.fromEntries(
    Object.entries(file.fields()).map(([id, stop]) => [
      id,
      {
        name: stop.get('name').text(),
        lat: stop.get('lat').number(),
        lng: stop.get('lng').number(),
        ...(stop.has('address') && { address: stop.get('address').text() }),
      },
    ]),
  )
}

function readVehicles(file: Value): Vehicle[] {
  return file.list().map((vehicle) => ({
    plate: vehicle.get('plate').text(),
    doors: vehicle.get('doors').number(),
    brand: vehicle.get('brand').text(),
    model: vehicle.get('model').text(),
  }))
}
