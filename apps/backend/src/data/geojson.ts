import type { Value } from './files.ts'

/** A point as GeoJSON writes it: longitude first. */
export type Position = [lng: number, lat: number]

/** A section's path as its GeoJSON file holds it, in the direction the section is driven. */
export interface Path {
  type: 'Feature'
  properties: Record<string, unknown> | null
  geometry: { type: 'LineString'; coordinates: Position[] }
}

/** The campus or the garage, as its GeoJSON file holds it. */
export interface Polygon {
  type: 'Feature'
  properties: Record<string, unknown> | null
  geometry: { type: 'Polygon'; coordinates: Position[][] }
}

/** Reads a section's path: a GeoJSON feature that holds one line. */
export function readPath(file: Value): Path {
  const coordinates = readCoordinates(file, 'LineString')
  const points = coordinates.list()
  if (points.length < 2) coordinates.fail(`expected at least two points, found ${points.length}`)
  points.forEach(checkPosition)
  return file.raw as Path
}

/** Reads the campus or the garage: a GeoJSON feature that holds one polygon. */
export function readPolygon(file: Value): Polygon {
  const coordinates = readCoordinates(file, 'Polygon')
  const boundaries = coordinates.list()
  if (boundaries.length === 0) coordinates.fail('expected at least one boundary, found none')
  for (const boundary of boundaries) boundary.list().forEach(checkPosition)
  return file.raw as Polygon
}

/** The coordinates of a GeoJSON feature, which must hold one geometry of `type`. */
function readCoordinates(file: Value, type: string): Value {
  if (file.get('type').raw !== 'Feature') file.get('type').expected('"Feature"')
  const geometry = file.get('geometry')
  if (geometry.get('type').raw !== type) geometry.get('type').expected(`"${type}"`)
  return geometry.get('coordinates')
}

function checkPosition(point: Value): void {
  const numbers = point.list()
  if (numbers.length !== 2) point.expected('[longitude, latitude]')
  for (const number of numbers) number.number()
}
