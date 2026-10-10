import type { LiveDeparture, LiveResponse, Position, RouteData } from '@ring/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf, vehicle } from './test/backend.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** Metres to a degree of latitude, on the sphere a path is measured on. */
const metresPerDegree = (6371008.8 * Math.PI) / 180

/** The point `metres` north of the line's first stop. Its path runs up a meridian and back. */
const north = (metres: number): Position => [32.78, 39.89 + metres / metresPerDegree]

const stop = (name: string, metres: number) => ({ name, lng: north(metres)[0], lat: north(metres)[1] })

/**
 * One line of two sections: Sarı Ring 1,000 m north from `a2Metro` to `doguYurtlar`, and Kırmızı Ring the
 * same way back.
 */
const routeData: RouteData = {
  stops: {
    a2Metro: stop('A2 Metro Çıkışı', 0),
    kolej: stop('Kolej', 400),
    makine: stop('Makine Mühendisliği', 700),
    doguYurtlar: stop('Doğu Yurtlar', 1000),
  },
  lines: [
    {
      id: 'yellow-red',
      name: 'Sarı-Kırmızı Ring',
      sections: [
        { name: 'Sarı Ring', color: '#FFFF57', path: [north(0), north(1000)] },
        { name: 'Kırmızı Ring', color: '#FF0000', path: [north(1000), north(0)] },
      ],
      stops: [
        { stop: 'a2Metro', place: 0, section: 0 },
        { stop: 'kolej', place: 400, section: 0 },
        { stop: 'makine', place: 700, section: 0 },
        { stop: 'doguYurtlar', place: 1000, section: 1 },
        { stop: 'makine', place: 1300, section: 1 },
        { stop: 'a2Metro', place: 2000, section: 1 },
      ],
    },
  ],
  vehicles: { '06 BK 1001': { brand: 'Otokar', model: 'Kent', doors: 3 } },
}

/** What the backend holds as the live response. */
let live: LiveResponse

beforeEach(() => {
  history.pushState(null, '')
  vi.useFakeTimers({ now: Date.parse('2026-10-08T13:45:00Z') })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      pathOf(url) === '/live' ? liveAnswer(live, new Date(Date.now())) : Response.json(routeData),
    ),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The page, loaded, with what the live response has on it. */
async function page() {
  render(<App />)
  await after(0)
}

/** The page's next ask for the live response, answered. */
const nextAnswer = () => after(3_000)

/**
 * The 16:40 Sarı-Kırmızı as `06 BK 1001` drives it: started at 16:39, or at `startedAt`, with its latest fix
 * `place` metres along the line's path. The line's estimates don't show.
 */
const tracking = (place: number, startedAt = '2026-10-08T16:39:20+03:00'): LiveResponse => {
  const departure: LiveDeparture = {
    line: 'yellow-red',
    time: '2026-10-08T16:40:00+03:00',
    state: 'tracked',
    vehicle: '06 BK 1001',
    startedAt,
    fix: { place, time: '2026-10-08T16:44:57+03:00' },
  }
  return liveWith({
    vehicles: [{ plate: '06 BK 1001' }],
    departures: [departure],
    lines: { 'yellow-red': { noEstimates: true } },
  })
}

const pin = (name: string) => within(screen.getByTestId('map')).getByRole('button', { name })

/** Where a pin is on the map. */
const placeOf = (pin: HTMLElement) => {
  const { lng, lat } = pin.closest<HTMLElement>('[data-lat]')!.dataset
  return [Number(lng), Number(lat)]
}

const partsOf = (pin: HTMLElement) => [...pin.querySelectorAll<HTMLElement>('*')]

/** What a pin is filled with. */
const fillOf = (pin: HTMLElement) => partsOf(pin).flatMap(({ style }) => style.backgroundColor || [])

/** Which way a pin's heading notch points, in degrees clockwise from north. */
const headingOf = (pin: HTMLElement) =>
  partsOf(pin).flatMap(({ style }) => /rotate\((.+)deg\)/.exec(style.transform)?.[1] ?? []).map(Number)

/** A point of the map, to a tenth of a metre. */
const near = ([lng, lat]: Position) => [expect.closeTo(lng, 6), expect.closeTo(lat, 6)]

test("a tracked bus is a pin on its latest fix along its line's path, in its section's colour, with a notch for its heading", async () => {
  live = tracking(250)
  await page()

  const onSari = pin('Sarı Ring 06 BK 1001')
  expect(placeOf(onSari)).toEqual(near(north(250)))
  expect(fillOf(onSari)).toEqual(['rgb(255, 255, 87)'])
  expect(headingOf(onSari)).toEqual([expect.closeTo(0, 1)])

  // 300 m into Kırmızı Ring, which runs back south.
  live = tracking(1300)
  await nextAnswer()

  const onKirmizi = pin('Kırmızı Ring 06 BK 1001')
  expect(placeOf(onKirmizi)).toEqual(near(north(700)))
  expect(fillOf(onKirmizi)).toEqual(['rgb(255, 0, 0)'])
  expect(Math.abs(headingOf(onKirmizi)[0])).toBeCloseTo(180, 1)
})

/** Opens the sheet of the stop with this name from its dot on the map. */
async function openStop(stop: string) {
  fireEvent.click(within(screen.getByTestId('map')).getByRole('button', { name: stop }))
  await after(0)
}

/** What the open stop sheet says under its title, top to bottom: a row as its lines, and anything else as its text. */
function said() {
  const sheet = screen.getByRole('heading', { level: 2 }).closest('section')!
  return [...sheet.querySelectorAll('li, h3, p')]
    .filter((part) => part.matches('li') || !part.closest('li'))
    .map((part) =>
      part.matches('li') ? [...part.querySelectorAll('p')].map((line) => line.textContent) : part.textContent,
    )
}

const noEstimates = "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show."

test('a tracked bus has a row at each stop passage still ahead of it, which reads how many stops away it is and when it departed, as its first section on Kırmızı Ring', async () => {
  // Between A2 Metro Çıkışı and Kolej.
  live = tracking(250)
  await page()

  await openStop('Kolej')
  expect(said()).toEqual([['Sarı Ring', '1 stop away', 'departed 16:39', noEstimates]])

  // It passes Makine Mühendisliği on Sarı Ring, and again on Kırmızı Ring after Doğu Yurtlar.
  await openStop('Makine Mühendisliği')
  expect(said()).toEqual([
    ['Sarı Ring', '2 stops away', 'departed 16:39', noEstimates],
    ['Kırmızı Ring', '4 stops away', 'departed 16:39 as Sarı Ring', noEstimates],
  ])

  // Past it on Sarı Ring.
  live = tracking(800)
  await nextAnswer()
  expect(said()).toEqual([['Kırmızı Ring', '2 stops away', 'departed 16:39 as Sarı Ring', noEstimates]])

  await openStop('Kolej')
  expect(said()).toEqual(['No more buses here today.'])
})

test('a tracked row reads "now" while its vehicle is at the stop, from 40 m before it along the path to 40 m after, and drops beyond that', async () => {
  live = tracking(359)
  await page()
  await openStop('Kolej')
  expect(said()).toEqual([['Sarı Ring', '1 stop away', 'departed 16:39', noEstimates]])

  // Kolej is 400 m along the path.
  live = tracking(360)
  await nextAnswer()
  expect(said()).toEqual([['Sarı Ring', 'now', 'departed 16:39', noEstimates]])

  live = tracking(440)
  await nextAnswer()
  expect(said()).toEqual([['Sarı Ring', 'now', 'departed 16:39', noEstimates]])

  live = tracking(441)
  await nextAnswer()
  expect(said()).toEqual(['No more buses here today.'])
})

test("at its line's first stop, a departure's row drops at its start and comes back if the start is taken back", async () => {
  /** The 16:40 with no vehicle having started it. */
  const unstarted = liveWith({
    departures: [{ line: 'yellow-red', time: '2026-10-08T16:40:00+03:00', state: 'ghostBus' }],
    lines: { 'yellow-red': { noEstimates: true } },
  })
  const row = ['Sarı Ring', 'running · position unknown', 'Departure 16:40, no signal.', noEstimates]
  live = unstarted
  await page()
  await openStop('A2 Metro Çıkışı')
  expect(said()).toEqual([row])

  // Its leave-event: the vehicle is still by the stop.
  live = tracking(0)
  await nextAnswer()
  expect(said()).toEqual(['No more buses here today.'])

  live = unstarted
  await nextAnswer()
  expect(said()).toEqual([row])
})

/** The marks that say "tracked" in a part of the page, as the colour each is filled with. */
const trackedMarks = (part: HTMLElement) =>
  [...part.querySelectorAll<HTMLElement>('.lucide-bus')].map((bus) => bus.parentElement!.style.backgroundColor)

test("a tracked row's status icon is the pin's mark, in the colour of the section the row is named by", async () => {
  live = tracking(250)
  await page()
  expect(trackedMarks(pin('Sarı Ring 06 BK 1001'))).toEqual(['rgb(255, 255, 87)'])

  await openStop('Makine Mühendisliği')

  const rows = screen.getAllByRole('listitem')
  expect(rows.map(trackedMarks)).toEqual([['rgb(255, 255, 87)'], ['rgb(255, 0, 0)']])
})

/** Opens a vehicle's sheet from its pin. */
async function openVehicle(pinName: string) {
  fireEvent.click(pin(pinName))
  await after(0)
}

/** What the rows of the open vehicle sheet read, top to bottom. */
const rows = () => {
  const values = screen.queryAllByRole('definition')
  return screen.queryAllByRole('term').map((term, row) => [term.textContent, values[row]?.textContent])
}

/** What the parts of a title are filled with, in turn. */
const fillsOf = (title: HTMLElement) => partsOf(title).flatMap(({ style }) => style.backgroundColor || [])

test("a tracked bus's pin opens its vehicle sheet: its section with the status icon, when it departed, and its departure, plate, make and doors", async () => {
  live = tracking(250)
  await page()

  await openVehicle('Sarı Ring 06 BK 1001')

  const title = screen.getByRole('heading', { name: 'Sarı Ring' })
  // The section's swatch, and the status icon.
  expect(fillsOf(title)).toEqual(['rgb(255, 255, 87)', 'rgb(255, 255, 87)'])
  expect(trackedMarks(title)).toEqual(['rgb(255, 255, 87)'])
  expect(screen.getByText('Tracked · departed 16:39')).toBeDefined()
  expect(rows()).toEqual([
    ['Departure', '16:40'],
    ['Plate', '06 BK 1001'],
    ['Bus', 'Otokar Kent'],
    ['Doors', '3'],
  ])
  expect(pin('Sarı Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')

  // The sheet follows the vehicle on to Kırmızı Ring.
  live = tracking(1300)
  await nextAnswer()

  expect(fillsOf(screen.getByRole('heading', { name: 'Kırmızı Ring' }))).toEqual(['rgb(255, 0, 0)', 'rgb(255, 0, 0)'])
  expect(pin('Kırmızı Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')
})

test('a start in a later minute than its departure time reads how many minutes late it was, in its rows and on its sheet', async () => {
  live = tracking(250, '2026-10-08T16:44:53+03:00')
  await page()

  await openStop('Makine Mühendisliği')
  expect(said()).toEqual([
    ['Sarı Ring', '2 stops away', 'departed 16:44 (4 min late)', noEstimates],
    ['Kırmızı Ring', '4 stops away', 'departed 16:44 (4 min late) as Sarı Ring', noEstimates],
  ])

  await openVehicle('Sarı Ring 06 BK 1001')
  expect(screen.getByText('Tracked · departed 16:44 (4 min late)')).toBeDefined()
  expect(rows()).toContainEqual(['Departure', '16:40'])

  // In its departure time's own minute.
  live = tracking(250, '2026-10-08T16:40:59+03:00')
  await nextAnswer()
  expect(screen.getByText('Tracked · departed 16:40')).toBeDefined()
})

/** The route lines the map draws: each as its colour and the points it runs through. */
const routeLines = () =>
  within(screen.getByTestId('map'))
    .queryAllByTestId('source')
    .flatMap((source) => {
      const { features } = JSON.parse(source.dataset.holds!) as {
        features: { properties: { color: string }; geometry: { coordinates: Position[] } }[]
      }
      return features.map(({ properties, geometry }) => ({ color: properties.color, path: geometry.coordinates }))
    })

test("while a tracked bus's sheet is open the map draws what is left of its route, from the bus to the end of the line, and it draws no route line otherwise", async () => {
  live = { ...tracking(250), vehicles: [{ plate: '06 BK 1001' }, vehicle('06 GE 5351')] }
  await page()
  expect(routeLines()).toEqual([])

  await openVehicle('Sarı Ring 06 BK 1001')
  expect(routeLines()).toEqual([
    { color: '#FFFF57', path: [near(north(250)), near(north(1000))] },
    { color: '#FF0000', path: [near(north(1000)), near(north(0))] },
  ])

  // On Kırmızı Ring, all of Sarı Ring is behind the vehicle.
  live = { ...tracking(1300), vehicles: live.vehicles }
  await nextAnswer()
  expect(routeLines()).toEqual([{ color: '#FF0000', path: [near(north(700)), near(north(0))] }])

  // An unmatched vehicle is on no line.
  await openVehicle('Unknown Ring 06 GE 5351')
  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(routeLines()).toEqual([])
})

test('when its start is taken back, the open sheet of a tracked bus is an unmatched vehicle\'s, and no route line is left', async () => {
  live = tracking(250)
  await page()
  await openVehicle('Sarı Ring 06 BK 1001')

  // Back by the first stop: the departure is unstarted again, and its vehicle is on no departure.
  live = liveWith({
    vehicles: [vehicle('06 BK 1001')],
    departures: [{ line: 'yellow-red', time: '2026-10-08T16:40:00+03:00', state: 'ghostBus' }],
    lines: { 'yellow-red': { noEstimates: true } },
  })
  await nextAnswer()

  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(rows()).toContainEqual(['Departure', 'Unknown'])
  expect(pin('Unknown Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')
  expect(routeLines()).toEqual([])
})

test('until the route data has arrived a tracked bus has no pin, and an unmatched vehicle has its own', async () => {
  live = { ...tracking(250), vehicles: [{ plate: '06 BK 1001' }, vehicle('06 DF 8063')] }
  vi.mocked(fetch).mockImplementation(async (url: unknown) => {
    if (pathOf(url) === '/live') return liveAnswer(live, new Date(Date.now()))
    throw new TypeError('Failed to fetch')
  })
  await page()

  const pins = within(screen.getByTestId('map')).getAllByRole('button')
  expect(pins.map((pin) => pin.getAttribute('aria-label'))).toEqual(['Unknown Ring 06 DF 8063'])
})
