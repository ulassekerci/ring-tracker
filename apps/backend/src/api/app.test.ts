import { gunzipSync } from 'node:zlib'
import type { RouteData } from '@ring/types'
import { along } from '@turf/along'
import { distance } from '@turf/distance'
import { length } from '@turf/length'
import { expect, test } from 'vitest'
// The page's tests of which stop passages get a row read the six lines from this copy made by hand.
import { sixLines } from '../../../web/src/test/support/six-lines.ts'
import { loadData } from '../data/load.ts'
import { createApp } from './app.ts'
import { liveCopy } from './live.ts'

/** A backend that has rebuilt today has a live response to serve. */
const live = () => liveCopy('{"vehicles":[]}')

// The files as committed.
const app = createApp(loadData(), { live })

const pageOrigin = 'https://ringnerede.com'

/** The route data, as `backend` answers a page on `origin`. */
const ask = (origin = pageOrigin, backend = app) => backend.request('/network', { headers: { Origin: origin } })

/** Whether `backend` lets a page on `origin` read its answers. */
const allows = async (origin: string, backend = app) =>
  (await ask(origin, backend)).headers.get('Access-Control-Allow-Origin') === origin

async function routeData(): Promise<RouteData> {
  const response = await ask()
  expect(response.status).toBe(200)
  return (await response.json()) as RouteData
}

test('the route data holds every stop, with its name and where it is', async () => {
  const { stops } = await routeData()

  expect(Object.keys(stops)).toHaveLength(36)
  expect(stops.isaOutbound).toEqual({ name: 'İsa Demiray', lat: 39.887465, lng: 32.777747 })
  expect(stops.doguYurtlar.name).toBe('Doğu Yurtlar')
})

const lineOf = (data: RouteData, id: string) => data.lines.find((line) => line.id === id)!

test('a line has its sections in the order they are driven, each with its color and its path', async () => {
  const data = await routeData()

  expect(data.lines.map((line) => line.id)).toEqual([
    'yellow-red',
    'brown',
    'blue',
    'purple',
    'gray-day',
    'gray-night',
  ])
  const line = lineOf(data, 'yellow-red')
  expect(line.name).toBe('Sarı-Kırmızı Ring')
  expect(line.sections.map(({ name, color }) => ({ name, color }))).toEqual([
    { name: 'Sarı Ring', color: '#FFFF57' },
    { name: 'Kırmızı Ring', color: '#FF0000' },
  ])
  // The first points of red-ring.geojson.
  expect(line.sections[1].path.slice(0, 2)).toEqual([
    [32.790628, 39.889331],
    [32.790615, 39.889477],
  ])
})

test("the page's tests have the stops and the six lines as the route data has them", async () => {
  const data = await routeData()
  /** What a stop sheet reads of the route data: each stop's name, and each line's sections and stop order. */
  const read = ({ stops, lines }: RouteData) => ({
    stops: Object.fromEntries(Object.entries(stops).map(([id, { name }]) => [id, name])),
    lines: lines.map(({ id, name, sections, stops }) => ({
      id,
      name,
      sections: sections.map(({ name, color }) => ({ name, color })),
      stops: stops.map(({ stop, section, headsign }) => ({ stop, section, headsign })),
    })),
  })

  expect(read(sixLines)).toEqual(read(data))
})

test("a line's stops come in its stop order, the stop where two sections meet counted once", async () => {
  const line = lineOf(await routeData(), 'yellow-red')

  // Sarı Ring lists 21 stops and Kırmızı Ring 13, and they meet at Doğu Yurtlar.
  expect(line.stops).toHaveLength(33)
  expect(line.stops.slice(0, 3).map(({ stop }) => stop)).toEqual(['a2Metro', 'kolej', 'boteOutbound'])
  expect(line.stops.slice(19, 22).map(({ stop }) => stop)).toEqual(['ziraat', 'doguYurtlar', 'isBank'])
  expect(line.stops.at(-1)!.stop).toBe('a2Metro')
})

test('each stop of a line says where it sits along the path, in metres the page can measure', async () => {
  const data = await routeData()

  for (const line of data.lines) {
    const coordinates = line.sections.flatMap(({ path }) => path)
    const path = { type: 'Feature' as const, properties: null, geometry: { type: 'LineString' as const, coordinates } }
    expect(line.stops[0].place).toBe(0)
    expect(line.stops.at(-1)!.place).toBeCloseTo(length(path, { units: 'meters' }), 6)
    line.stops.forEach(({ stop, place }, i) => {
      if (i > 0) expect(place).toBeGreaterThanOrEqual(line.stops[i - 1].place)
      // The point that many metres along the joined paths, as turf measures them, is by the stop.
      const { lat, lng } = data.stops[stop]
      const there = along(path, place, { units: 'meters' })
      expect(distance(there, [lng, lat], { units: 'meters' })).toBeLessThan(60)
    })
  }
  // Havacılık sits on the way back, 3,337 m along. The way out passes it earlier.
  const havacilik = lineOf(data, 'yellow-red').stops.find(({ stop }) => stop === 'havacilik')!
  expect(Math.round(havacilik.place)).toBe(3337)
})

test('each stop of a line says which section a vehicle departs it on', async () => {
  const data = await routeData()
  const sectionAt = (line: string, position: number) => {
    const { sections, stops } = lineOf(data, line)
    return `${stops[position].stop} ${sections[stops[position].section].name}`
  }

  expect(sectionAt('yellow-red', 0)).toBe('a2Metro Sarı Ring')
  expect(sectionAt('yellow-red', 19)).toBe('ziraat Sarı Ring')
  // Where Sarı Ring ends and Kırmızı Ring starts.
  expect(sectionAt('yellow-red', 20)).toBe('doguYurtlar Kırmızı Ring')
  expect(sectionAt('yellow-red', 21)).toBe('isBank Kırmızı Ring')
  // The line's last stop, which no vehicle departs.
  expect(sectionAt('yellow-red', 32)).toBe('a2Metro Kırmızı Ring')
  expect(lineOf(data, 'purple').stops.every(({ section }) => section === 0)).toBe(true)
})

test('a stop its section passes twice says where a vehicle is heading from it, and no other stop does', async () => {
  const data = await routeData()
  const headsigns = (line: string, stop: string) =>
    lineOf(data, line)
      .stops.filter((lineStop) => lineStop.stop === stop)
      .map(({ headsign }) => headsign)

  // Gri passes İsa Demiray on its way to Doğu Yurtlar, and again on its way to A2 Metro Çıkışı.
  expect(headsigns('gray-day', 'isaOutbound')).toEqual(['doguYurtlar', 'a2Metro'])
  expect(headsigns('gray-night', 'isaOutbound')).toEqual(['doguYurtlar', 'a2Metro'])
  // Sarı-Kırmızı passes Makine Mühendisliği twice too, once on each section.
  expect(headsigns('yellow-red', 'makine')).toEqual([undefined, undefined])
  expect(lineOf(data, 'purple').stops.some((stop) => 'headsign' in stop)).toBe(false)
})

test("the route data holds each vehicle's make and doors, by its plate", async () => {
  const { vehicles } = await routeData()

  expect(Object.keys(vehicles)).toHaveLength(12)
  expect(vehicles['06 DF 8063']).toEqual({ brand: 'Otokar', model: 'Kent', doors: 3 })
  expect(vehicles['06 GE 5351']).toEqual({ brand: 'Mercedes-Benz', model: 'Intouro', doors: 2 })
})

test('the backend allows the page at https://ringnerede.com to read its answers, and no other origin', async () => {
  expect(await allows('https://ringnerede.com')).toBe(true)
  expect(await allows('https://www.ringnerede.com')).toBe(false)
  expect(await allows('https://example.com')).toBe(false)
  expect(await allows('http://localhost:5173')).toBe(false)
})

test('a backend started for a page somewhere else allows that origin instead', async () => {
  const local = createApp(loadData(), { pageOrigin: 'http://localhost:5173', live })

  expect(await allows('http://localhost:5173', local)).toBe(true)
  expect(await allows('https://ringnerede.com', local)).toBe(false)
})

test('the route data is sent compressed to a browser that takes it so', async () => {
  const response = await app.request('/network', { headers: { 'Accept-Encoding': 'gzip, deflate, br' } })

  expect(response.headers.get('Content-Encoding')).toBe('gzip')
  const sent = Buffer.from(await response.arrayBuffer())
  expect(sent.length).toBeLessThan(20_000)
  expect(JSON.parse(gunzipSync(sent).toString())).toEqual(await routeData())
})
