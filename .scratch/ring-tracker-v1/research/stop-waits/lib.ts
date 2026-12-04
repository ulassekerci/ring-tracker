// Shared loading for the stop-waits scripts: the cache extract.ts wrote, the files in data/, and helpers.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadData, ServiceTime } from '../../../../apps/backend/src/data/load.ts'
import type { Line } from '../../../../apps/backend/src/data/load.ts'
import type { StoredTrip } from '../../../../apps/backend/src/predictor/history.ts'

export const data = loadData()
const cache = join(import.meta.dirname, 'cache')

export interface Fix {
  /** Seconds after the trip's departure time. */
  after: number
  /** Progress along the line's path, as the projection kept it. */
  s: number
  /** Upstream's speed in km/h, null where the row has none. */
  sp: number | null
  lat: number
  lng: number
  ago: number | null
}

export const history: StoredTrip[] = JSON.parse(readFileSync(join(cache, 'history.json'), 'utf8')).map(
  (t: any) => ({ ...t, time: new ServiceTime(t.time) }),
)
const rawFixes: Record<string, [number, number, number | null, number, number, number | null][]> = JSON.parse(
  readFileSync(join(cache, 'fixes.json'), 'utf8'),
)
export const fixesOf = new Map<number, Fix[]>(
  Object.entries(rawFixes).map(([id, list]) => [
    Number(id),
    list.map(([after, s, sp, lat, lng, ago]) => ({ after, s, sp, lat, lng, ago })),
  ]),
)

export const lineOf = new Map<string, Line>(data.lines.map((line) => [line.id, line]))

/** A trip's departure time in ms. */
export const departsAt = (trip: StoredTrip) => trip.time.toLuxon(trip.serviceDay).toMillis()

/** The ISO week of a service day, and whether it is odd (tuning) or even (judging). */
export function isoWeek(day: string): number {
  const d = new Date(`${day}T12:00:00Z`)
  const dayNum = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
}

/** Straight-line distance in metres. */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = 6371008.8
  const toRad = Math.PI / 180
  const dLat = (b.lat - a.lat) * toRad
  const dLng = (b.lng - a.lng) * toRad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(h))
}

/**
 * The middle stop (not the line's first or last) whose 80 m along the path, 40 m before to 40 m after, holds
 * `s`, by its position. None elsewhere.
 */
export function stopAlong(line: Line, s: number, around = 40): number | undefined {
  for (let k = 1; k < line.places.length - 1; k++) {
    if (s >= line.places[k] - around && s <= line.places[k] + around) return k
  }
  return undefined
}

/** The middle stop within `within` metres straight-line of a fix, the nearest, by its position. */
export function stopStraight(line: Line, fix: { lat: number; lng: number }, within = 40): number | undefined {
  let best: number | undefined
  let bestD = within
  for (let k = 1; k < line.places.length - 1; k++) {
    const d = metres(fix, data.stops[line.stops[k]])
    if (d <= bestD) [best, bestD] = [k, d]
  }
  return best
}

export const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo)
}
export const share = (n: number, d: number) => (d === 0 ? '-' : `${((100 * n) / d).toFixed(1)}%`)
export const f1 = (x: number) => (Number.isNaN(x) ? '-' : x.toFixed(1))
