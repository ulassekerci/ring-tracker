import type {
  LiveResponse,
  LiveTrackedDeparture,
  LiveUnstartedDeparture,
  LiveVehicleAt,
  LiveWaitingVehicle,
  Position,
  RouteData,
} from '@ring/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf, vehicle } from './test/backend.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** Metres to a degree of latitude, on the sphere a path is measured on. */
const metresPerDegree = (6371008.8 * Math.PI) / 180

/** The point `metres` north of where the two lines start. Their paths run up a meridian. */
const north = (metres: number): Position => [32.78, 39.89 + metres / metresPerDegree]

const stop = (name: string, metres: number) => ({ name, lng: north(metres)[0], lat: north(metres)[1] })

/**
 * Two lines. Mor Ring runs 1,000 m north from `a1Kapisi`. Sarı-Kırmızı Ring has two sections: Sarı Ring the
 * same way from `a2Metro`, and Kırmızı Ring back.
 */
const routeData: RouteData = {
  stops: {
    a1Kapisi: stop('A1 Kapısı', 0),
    a2Metro: stop('A2 Metro Çıkışı', 0),
    kolej: stop('Kolej', 400),
    makine: stop('Makine Mühendisliği', 700),
    doguYurtlar: stop('Doğu Yurtlar', 1000),
  },
  lines: [
    {
      id: 'purple',
      name: 'Mor Ring',
      sections: [{ name: 'Mor Ring', color: '#800080', path: [north(0), north(1000)] }],
      stops: [
        { stop: 'a1Kapisi', place: 0, section: 0 },
        { stop: 'kolej', place: 400, section: 0 },
        { stop: 'doguYurtlar', place: 1000, section: 0 },
      ],
    },
    {
      id: 'yellow-red',
      name: 'Sarı-Kırmızı Ring',
      sections: [
        { name: 'Sarı Ring', color: '#FFFF57', path: [north(0), north(1000)] },
        { name: 'Kırmızı Ring', color: '#FF0000', path: [north(1000), north(0)] },
      ],
      stops: [
        { stop: 'a2Metro', place: 0, section: 0 },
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
  vi.useFakeTimers({ now: Date.parse('2026-10-08T17:25:00Z') })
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

/** Somewhere on campus that is on neither line. */
const offTheLines = { lat: 39.9052, lng: 32.7707 }

/** A waiting bus as the live response holds it, listed at 20:22. `at` is where its latest fix is, by its departure. */
const waiting = (plate: string, at: LiveVehicleAt, { lat, lng } = offTheLines): LiveWaitingVehicle => ({
  plate,
  lat,
  lng,
  listedAt: '2026-10-08T20:22:10+03:00',
  at,
})

/** The 20:30 Mor Ring before a vehicle has started it, with the vehicles the response names as expected for it. */
const the2030 = (state: LiveUnstartedDeparture['state'], ...expected: string[]): LiveUnstartedDeparture => ({
  line: 'purple',
  time: '2026-10-08T20:30:00+03:00',
  state,
  ...(expected.length > 0 && { expected }),
})

const pins = () =>
  within(screen.getByTestId('map'))
    .getAllByRole('button')
    .filter((button) => button.matches('[data-stale]'))

const pin = (name: string) => within(screen.getByTestId('map')).getByRole('button', { name })

/** Where a pin is on the map. */
const placeOf = (pin: HTMLElement) => {
  const { lng, lat } = pin.closest<HTMLElement>('[data-lat]')!.dataset
  return [Number(lng), Number(lat)]
}

/** The marks in a part of the page that say "waiting", each a stopwatch. */
const waitingMarks = (part: HTMLElement) => [...part.querySelectorAll('.lucide-timer')]

test('a waiting bus is a stopwatch pin on its latest fix, at the garage or anywhere else, and every waiting bus has its own', async () => {
  const atTheStop = { lat: 39.8901, lng: 32.7801 }
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'garage'), waiting('06 BK 1002', 'firstStop', atTheStop)],
    departures: [the2030('notDeparted', '06 BK 1002', '06 BK 1001')],
  })
  await page()

  expect(pins().map((pin) => pin.getAttribute('aria-label'))).toEqual([
    'Mor Ring 06 BK 1001, waiting',
    'Mor Ring 06 BK 1002, waiting',
  ])
  expect(placeOf(pin('Mor Ring 06 BK 1001, waiting'))).toEqual([offTheLines.lng, offTheLines.lat])
  expect(placeOf(pin('Mor Ring 06 BK 1002, waiting'))).toEqual([atTheStop.lng, atTheStop.lat])
  expect(pins().map((pin) => waitingMarks(pin).length)).toEqual([1, 1])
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

test("a departure's rows read when it departs and where its waiting bus is, over the departures no bus waits for, with the pin's stopwatch as their status icon", async () => {
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'garage')],
    departures: [
      the2030('notDeparted', '06 BK 1001'),
      { line: 'purple', time: '2026-10-08T21:10:00+03:00', state: 'notDeparted' },
    ],
  })
  await page()

  await openStop('Kolej')
  expect(said()).toEqual([
    ['Mor Ring', 'departs 20:30', 'Bus is at the garage, departs A1 Kapısı at 20:30.'],
    'Not departed yet',
    ['Mor Ring', 'Departs A1 Kapısı at 21:10'],
  ])
  expect(screen.getAllByRole('listitem').map((row) => waitingMarks(row).length)).toEqual([1, 0])
})

test('a row names the first stop once, by where its bus is: waiting at it or on its way to it, and "as Sarı Ring" on a Kırmızı row', async () => {
  /** The 16:40 Sarı-Kırmızı, with one vehicle expected for it. */
  const the1640: LiveUnstartedDeparture = {
    line: 'yellow-red',
    time: '2026-10-08T16:40:00+03:00',
    state: 'notDeparted',
    expected: ['06 BK 1001'],
  }
  live = liveWith({ vehicles: [waiting('06 BK 1001', 'firstStop')], departures: [the1640] })
  await page()

  // Sarı-Kırmızı passes it on Sarı Ring, and again on Kırmızı Ring.
  await openStop('Makine Mühendisliği')
  expect(said()).toEqual([
    ['Sarı Ring', 'departs 16:40', 'Bus is waiting at A2 Metro Çıkışı, departs at 16:40.'],
    [
      'Kırmızı Ring',
      'departs 16:40 as Sarı Ring',
      'Bus is waiting at A2 Metro Çıkışı, departs at 16:40 as Sarı Ring.',
    ],
  ])

  live = liveWith({ vehicles: [waiting('06 BK 1001', 'elsewhere')], departures: [the1640] })
  await nextAnswer()
  expect(said()).toEqual([
    ['Sarı Ring', 'departs 16:40', 'Bus is on its way to A2 Metro Çıkışı, departs at 16:40.'],
    [
      'Kırmızı Ring',
      'departs 16:40 as Sarı Ring',
      'Bus is on its way to A2 Metro Çıkışı, departs at 16:40 as Sarı Ring.',
    ],
  ])

  live = liveWith({ vehicles: [waiting('06 BK 1001', 'garage')], departures: [the1640] })
  await nextAnswer()
  expect(said()[1]).toEqual([
    'Kırmızı Ring',
    'departs 16:40 as Sarı Ring',
    'Bus is at the garage, departs A2 Metro Çıkışı at 16:40 as Sarı Ring.',
  ])
})

test('a due departure\'s rows read "due" with its time and that its bus is due to depart now, over the departures no bus waits for', async () => {
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'firstStop')],
    departures: [
      the2030('due', '06 BK 1001'),
      { line: 'yellow-red', time: '2026-10-08T20:40:00+03:00', state: 'notDeparted' },
    ],
  })
  await page()

  await openStop('Doğu Yurtlar')
  // Mor Ring ends there, and Sarı-Kırmızı departs it on Kırmızı Ring.
  expect(said()).toEqual([
    'Not departed yet',
    ['Kırmızı Ring', 'Departs A2 Metro Çıkışı at 20:40 as Sarı Ring'],
  ])

  await openStop('Kolej')
  expect(said()).toEqual([['Mor Ring', 'due 20:30', 'Bus is waiting at A1 Kapısı, due to depart now.']])
  expect(screen.getAllByRole('listitem').map((row) => waitingMarks(row).length)).toEqual([1])

  live = liveWith({ vehicles: [waiting('06 BK 1001', 'garage')], departures: [the2030('due', '06 BK 1001')] })
  await nextAnswer()
  expect(said()).toEqual([['Mor Ring', 'due 20:30', 'Bus is at the garage, due to depart now.']])
})

/** Mor Ring's stop times: a minute to depart A1 Kapısı, 4 min to Kolej and 10 to Doğu Yurtlar. */
const morTimes = [60, 240, 600]

test('with stop times, a waiting row leads with the minutes to the stop, over when its departure departs', async () => {
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'garage')],
    departures: [{ ...the2030('notDeparted', '06 BK 1001'), stopTimes: morTimes }],
  })
  await page()

  // It is 20:25, and the bus is likely at Kolej at 20:34.
  await openStop('Kolej')
  expect(said()).toEqual([
    ['Mor Ring', '9 min · departs 20:30', 'Bus is at the garage, departs A1 Kapısı at 20:30.'],
  ])
})

test('with stop times, a due row leads with the minutes to the stop as if the bus departed now, over when it was due, with or without a bus to describe', async () => {
  vi.setSystemTime(Date.parse('2026-10-08T20:32:00+03:00'))
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'firstStop')],
    departures: [{ ...the2030('due', '06 BK 1001'), stopTimes: morTimes }],
  })
  await page()

  // Kolej is 3 min after the first stop.
  await openStop('Kolej')
  expect(said()).toEqual([['Mor Ring', '3 min · due 20:30', 'Bus is waiting at A1 Kapısı, due to depart now.']])
  await openStop('A1 Kapısı')
  expect(said()).toEqual([['Mor Ring', 'now · due 20:30', 'Bus is waiting at A1 Kapısı, due to depart now.']])

  // It goes on being 3 min away for as long as the departure is due.
  await after(60_000)
  await openStop('Kolej')
  expect(said()).toEqual([['Mor Ring', '3 min · due 20:30', 'Bus is waiting at A1 Kapısı, due to depart now.']])

  live = liveWith({ departures: [{ ...the2030('due'), stopTimes: morTimes }] })
  await nextAnswer()
  expect(said()).toEqual([['Mor Ring', '3 min · due 20:30']])
})

test('a row describes the first expected vehicle the response names, and says nothing about a bus when it names none or that vehicle is on a trip of another line', async () => {
  const the2110: LiveUnstartedDeparture = { line: 'purple', time: '2026-10-08T21:10:00+03:00', state: 'notDeparted' }
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'garage'), waiting('06 BK 1002', 'firstStop')],
    departures: [the2030('due', '06 BK 1002', '06 BK 1001')],
  })
  await page()
  await openStop('Kolej')
  expect(said()).toEqual([['Mor Ring', 'due 20:30', 'Bus is waiting at A1 Kapısı, due to depart now.']])

  // Its only expected vehicle isn't listed, so the response names none.
  live = liveWith({ departures: [the2030('due')] })
  await nextAnswer()
  expect(said()).toEqual([['Mor Ring', 'due 20:30']])

  // The first it names drives the 20:00 Sarı-Kırmızı, and the second waits.
  const driving = liveWith({
    vehicles: [{ plate: '06 BK 1001' }, waiting('06 BK 1002', 'garage')],
    departures: [
      {
        line: 'yellow-red',
        time: '2026-10-08T20:00:00+03:00',
        state: 'tracked',
        vehicle: '06 BK 1001',
        startedAt: '2026-10-08T20:00:20+03:00',
        fix: { place: 1900, time: '2026-10-08T20:30:57+03:00' },
      },
    ],
  })
  live = { ...driving, departures: [...driving.departures, the2030('due', '06 BK 1001', '06 BK 1002')] }
  await nextAnswer()
  expect(said()).toEqual([['Mor Ring', 'due 20:30']])

  live = { ...driving, departures: [...driving.departures, { ...the2110, expected: ['06 BK 1001', '06 BK 1002'] }] }
  await nextAnswer()
  expect(said()).toEqual(['Not departed yet', ['Mor Ring', 'Departs A1 Kapısı at 21:10']])
})

/**
 * The 19:50 Mor Ring, which `06 BK 1001` drives and is past Kolej on, with its stop times when its line's
 * estimates show.
 */
const the1950 = (stopTimes?: number[]): LiveTrackedDeparture => ({
  line: 'purple',
  time: '2026-10-08T19:50:00+03:00',
  state: 'tracked',
  vehicle: '06 BK 1001',
  startedAt: '2026-10-08T19:50:20+03:00',
  fix: { place: 700, time: '2026-10-08T20:24:57+03:00' },
  ...(stopTimes && { stopTimes }),
})

test('a departure whose first expected vehicle is still on a trip of its line reads, under "Not departed yet", when that bus should be back: the likely time at its trip’s last stop. Neither its row nor its bus has a stopwatch, and once the bus is back the row reads as a waiting bus’s', async () => {
  // Likely at Doğu Yurtlar, where its trip ends, 38 min and 20 s after 19:50.
  const onItsTrip = [{ plate: '06 BK 1001' }]
  live = liveWith({
    vehicles: onItsTrip,
    departures: [the1950([20, 1500, 2300]), the2030('notDeparted', '06 BK 1001')],
  })
  await page()
  expect(pins().map((pin) => pin.getAttribute('aria-label'))).toEqual(['Mor Ring 06 BK 1001'])
  expect(waitingMarks(screen.getByTestId('map'))).toEqual([])

  await openStop('Kolej')
  expect(said()).toEqual([
    'Not departed yet',
    ['Mor Ring', 'departs 20:30', 'The 19:50 bus should be back by 20:28 to drive it.'],
  ])
  expect(waitingMarks(screen.getByRole('listitem'))).toEqual([])

  // With its own stop times, the row leads with them as any other.
  live = liveWith({
    vehicles: onItsTrip,
    departures: [the1950([20, 1500, 2300]), { ...the2030('notDeparted', '06 BK 1001'), stopTimes: morTimes }],
  })
  await nextAnswer()
  expect(said()).toEqual([
    'Not departed yet',
    ['Mor Ring', '9 min · departs 20:30', 'The 19:50 bus should be back by 20:28 to drive it.'],
  ])

  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'firstStop')],
    departures: [the2030('notDeparted', '06 BK 1001')],
  })
  await nextAnswer()
  expect(said()).toEqual([['Mor Ring', 'departs 20:30', 'Bus is waiting at A1 Kapısı, departs at 20:30.']])
})

test('on a line whose estimates don’t show, a departure whose expected vehicle is still on its trip doesn’t read when that bus should be back', async () => {
  live = liveWith({
    vehicles: [{ plate: '06 BK 1001' }],
    departures: [the1950(), the2030('notDeparted', '06 BK 1001')],
    lines: { purple: { noEstimates: true } },
  })
  await page()

  await openStop('Kolej')
  expect(said()).toEqual([
    'Not departed yet',
    ['Mor Ring', 'Departs A1 Kapısı at 20:30', "Estimates for Mor Ring aren't reliable enough to show."],
  ])
})

test('a due departure whose expected vehicle is still on its trip reads that the bus is on its way back, on a line whose estimates don’t show too', async () => {
  vi.setSystemTime(Date.parse('2026-10-08T20:31:00+03:00'))
  live = liveWith({
    vehicles: [{ plate: '06 BK 1001' }],
    departures: [the1950([20, 1500, 2520]), the2030('due', '06 BK 1001')],
  })
  await page()

  await openStop('Kolej')
  expect(said()).toEqual([['Mor Ring', 'due 20:30', 'The 19:50 bus is on its way back, due to depart now.']])

  live = liveWith({
    vehicles: [{ plate: '06 BK 1001' }],
    departures: [the1950(), the2030('due', '06 BK 1001')],
    lines: { purple: { noEstimates: true } },
  })
  await nextAnswer()
  expect(said()).toEqual([
    [
      'Mor Ring',
      'due 20:30',
      'The 19:50 bus is on its way back, due to depart now.',
      "Estimates for Mor Ring aren't reliable enough to show.",
    ],
  ])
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

/** The line of status under the open sheet's title. */
const status = () => screen.getByRole('heading', { level: 2 }).nextElementSibling?.textContent

/** What the parts of a title are filled with, in turn. */
const fillsOf = (title: HTMLElement) =>
  [...title.querySelectorAll<HTMLElement>('*')].flatMap(({ style }) => style.backgroundColor || [])

test("a waiting bus's pin opens its vehicle sheet: its departure's first section with the stopwatch, where it is and when it departs, and its departure, plate, make, doors and when it was listed", async () => {
  /** The bus before its departure time, with its latest fix there. */
  const waitingAt = (at: LiveVehicleAt) =>
    liveWith({ vehicles: [waiting('06 BK 1001', at)], departures: [the2030('notDeparted', '06 BK 1001')] })
  live = waitingAt('garage')
  await page()

  await openVehicle('Mor Ring 06 BK 1001, waiting')

  const title = screen.getByRole('heading', { name: 'Mor Ring' })
  // The section's swatch: the stopwatch is in no section's colour.
  expect(fillsOf(title)).toEqual(['rgb(128, 0, 128)'])
  expect(waitingMarks(title)).toHaveLength(1)
  expect(status()).toBe('At the garage · departs A1 Kapısı at 20:30')
  expect(rows()).toEqual([
    ['Departure', '20:30'],
    ['Plate', '06 BK 1001'],
    ['Bus', 'Otokar Kent'],
    ['Doors', '3'],
    ['Listed at', '20:22'],
  ])
  expect(pin('Mor Ring 06 BK 1001, waiting').getAttribute('aria-current')).toBe('true')

  live = waitingAt('elsewhere')
  await nextAnswer()
  expect(status()).toBe('On its way to A1 Kapısı · departs at 20:30')

  live = waitingAt('firstStop')
  await nextAnswer()
  expect(status()).toBe('Waiting at A1 Kapısı · departs at 20:30')
})

test("a due bus's sheet reads that it hasn't departed, when it was due, and where it is", async () => {
  live = liveWith({ vehicles: [waiting('06 BK 1001', 'firstStop')], departures: [the2030('due', '06 BK 1001')] })
  await page()

  await openVehicle('Mor Ring 06 BK 1001, waiting')

  expect(status()).toBe('Not departed · due 20:30, departs now · waiting at A1 Kapısı')
  expect(rows()).toEqual([
    ['Departure', '20:30'],
    ['Plate', '06 BK 1001'],
    ['Bus', 'Otokar Kent'],
    ['Doors', '3'],
    ['Listed at', '20:22'],
  ])
})

/** The line under the open vehicle sheet's rows. */
const note = () => screen.getByRole('heading', { level: 2 }).closest('section')!.querySelector('dl + p')?.textContent

test('an unmatched vehicle that lost a departure reads which it was due to drive, and that it is listed, waiting at the first stop while it is there', async () => {
  /** The vehicle after it has lost the 20:30 Mor Ring, which is a ghost bus. */
  const lostIt = (at: LiveVehicleAt) =>
    liveWith({
      vehicles: [{ ...waiting('06 BK 1001', at), lost: { line: 'purple', time: '2026-10-08T20:30:00+03:00' } }],
      departures: [the2030('ghostBus')],
    })
  live = lostIt('firstStop')
  await page()

  await openVehicle('Unknown Ring 06 BK 1001')

  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(status()).toBe('Listed, waiting at A1 Kapısı')
  expect(rows()).toEqual([
    ['Departure', 'Unknown'],
    ['Plate', '06 BK 1001'],
    ['Bus', 'Otokar Kent'],
    ['Doors', '3'],
    ['Listed at', '20:22'],
  ])
  expect(note()).toBe("No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed.")

  live = lostIt('elsewhere')
  await nextAnswer()
  expect(status()).toBe('Listed')
  expect(note()).toBe("No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed.")

  live = lostIt('garage')
  await nextAnswer()
  expect(status()).toBe('Listed')

  // The departure's window has closed: the response doesn't name it any more.
  live = liveWith({ vehicles: [{ plate: '06 BK 1001', ...offTheLines, listedAt: '2026-10-08T20:22:10+03:00' }] })
  await nextAnswer()
  expect(note()).toBe('No arrival estimate.')
  expect(screen.getByRole('heading', { level: 2 }).nextElementSibling).toBeNull()
})

test('a departure of a later section is named by its first: a vehicle that lost a Sarı-Kırmızı departure was due to drive Sarı Ring', async () => {
  live = liveWith({
    vehicles: [
      { ...waiting('06 BK 1001', 'elsewhere'), lost: { line: 'yellow-red', time: '2026-10-08T16:40:00+03:00' } },
    ],
  })
  await page()

  await openVehicle('Unknown Ring 06 BK 1001')

  expect(note()).toBe("No arrival estimate. It was due to drive the 16:40 Sarı Ring and hasn't departed.")
})

test('until the route data has arrived a waiting bus has no pin: its line names it', async () => {
  live = liveWith({
    vehicles: [waiting('06 BK 1001', 'garage'), vehicle('06 BK 1002')],
    departures: [the2030('notDeparted', '06 BK 1001')],
  })
  vi.mocked(fetch).mockImplementation(async (url: unknown) => {
    if (pathOf(url) === '/live') return liveAnswer(live, new Date(Date.now()))
    throw new TypeError('Failed to fetch')
  })
  await page()

  expect(pins().map((pin) => pin.getAttribute('aria-label'))).toEqual(['Unknown Ring 06 BK 1002'])
})

test('the open sheet of a waiting bus follows its vehicle: a tracked bus\'s once it starts its departure, and an unmatched vehicle\'s once it has lost it', async () => {
  live = liveWith({ vehicles: [waiting('06 BK 1001', 'firstStop')], departures: [the2030('due', '06 BK 1001')] })
  await page()
  await openVehicle('Mor Ring 06 BK 1001, waiting')

  live = liveWith({
    vehicles: [{ plate: '06 BK 1001' }],
    departures: [
      {
        line: 'purple',
        time: '2026-10-08T20:30:00+03:00',
        state: 'tracked',
        vehicle: '06 BK 1001',
        startedAt: '2026-10-08T20:32:10+03:00',
        fix: { place: 250, time: '2026-10-08T20:32:57+03:00' },
      },
    ],
  })
  await nextAnswer()
  expect(status()).toBe('Tracked · departed 20:30')
  expect(pin('Mor Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')

  live = liveWith({
    vehicles: [{ ...waiting('06 BK 1001', 'elsewhere'), lost: { line: 'purple', time: '2026-10-08T20:30:00+03:00' } }],
    departures: [the2030('ghostBus')],
  })
  await nextAnswer()
  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(status()).toBe('Listed')
  expect(pin('Unknown Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')
})

const near = ([lng, lat]: Position) => [expect.closeTo(lng, 6), expect.closeTo(lat, 6)]

/** The route lines the map draws: each as its colour and the points it runs through. */
const routeLines = () =>
  within(screen.getByTestId('map'))
    .queryAllByTestId('source')
    .map((source) => {
      const { properties, geometry } = JSON.parse(source.dataset.holds!) as {
        properties: { color: string }
        geometry: { coordinates: Position[] }
      }
      return { color: properties.color, path: geometry.coordinates }
    })

test("while a waiting bus's sheet is open the map draws the whole of its departure's first section, wherever the bus is, and not the sections after it", async () => {
  /** A Sarı-Kırmızı departure at the 20:30's time. */
  const departure = (...said: Parameters<typeof the2030>) => ({ ...the2030(...said), line: 'yellow-red' })
  live = liveWith({ vehicles: [waiting('06 BK 1001', 'garage')], departures: [departure('notDeparted', '06 BK 1001')] })
  await page()
  expect(routeLines()).toEqual([])

  await openVehicle('Sarı Ring 06 BK 1001, waiting')
  // Sarı Ring from its first stop to its last. Kırmızı Ring, which the departure drives after it, isn't drawn.
  const sari = { color: '#FFFF57', path: [near(north(0)), near(north(1000))] }
  expect(routeLines()).toEqual([sari])

  live = liveWith({ vehicles: [waiting('06 BK 1001', 'firstStop')], departures: [departure('due', '06 BK 1001')] })
  await nextAnswer()
  expect(routeLines()).toEqual([sari])

  // Once it has lost the departure it is an unmatched vehicle, which is on no line.
  const lost = { line: 'yellow-red', time: '2026-10-08T20:30:00+03:00' }
  live = liveWith({ vehicles: [{ ...waiting('06 BK 1001', 'elsewhere'), lost }], departures: [departure('ghostBus')] })
  await nextAnswer()
  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(routeLines()).toEqual([])
})
