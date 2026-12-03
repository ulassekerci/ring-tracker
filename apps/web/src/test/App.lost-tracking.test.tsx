import type { LiveLostDeparture, LiveResponse, LiveTrackedDeparture, Position } from '@ring/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App.tsx'
import { liveAnswer, liveWith, pathOf } from './support/backend.ts'
import { north, outAndBack } from './support/out-and-back.ts'

vi.mock('react-map-gl/maplibre', () => import('./support/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse

beforeEach(() => {
  history.pushState(null, '')
  // 16:45:00 on campus.
  vi.useFakeTimers({ now: Date.parse('2026-10-08T16:45:00+03:00') })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      pathOf(url) === '/live' ? liveAnswer(live, new Date(Date.now())) : Response.json(outAndBack),
    ),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The page, loaded, with what the live response has on it. */
async function page() {
  render(<App />)
  await after(0)
}

/** The page as it is this many seconds on: the asks in between are answered. */
const seconds = (seconds: number) => after(seconds * 1000)

/** The page as it is once its next ask is answered: it asks every 3 s. */
const nextAnswer = () => seconds(3)

/**
 * The 16:40 Sarı-Kırmızı as `06 BK 1001` drives it, on a line whose estimates show. Its latest fix is of
 * 16:45:00, 160 m along the line's path: 200 m before where Kolej is reached. Its stop times put it 2 m/s from
 * there on: at Kolej's reached mark at 16:46:40, at Makine Mühendisliği's at 16:49:10, at Doğu Yurtlar's at
 * 16:51:40, at Makine Mühendisliği's again at 16:54:10 and at A2 Metro Çıkışı's at 17:00:00. It has departed
 * A2 Metro Çıkışı, which has its fix's time and no range.
 */
const the1640: LiveTrackedDeparture = {
  line: 'yellow-red',
  time: '2026-10-08T16:40:00+03:00',
  state: 'tracked',
  vehicle: '06 BK 1001',
  startedAt: '2026-10-08T16:39:20+03:00',
  fix: { place: 160, time: '2026-10-08T16:45:00+03:00' },
  stopTimes: [300, 400, 550, 700, 850, 1200],
  ranges: [null, [390, 470], [500, 640], [640, 800], [700, 1150], [1000, 1500]],
}

const tracking = (departure: LiveTrackedDeparture = the1640): LiveResponse =>
  liveWith({ vehicles: [{ plate: departure.vehicle }], departures: [departure] })

/**
 * The 16:40 once its bus has lost its tracking: a ghost bus that keeps the last fix and the estimates made at
 * it, and names no vehicle. Its vehicle isn't shown.
 */
function lost({ line, time, fix, stopTimes, departedTimes, ranges }: LiveTrackedDeparture = the1640): LiveResponse {
  const ghost: LiveLostDeparture = { line, time, state: 'ghostBus', fix, stopTimes, departedTimes, ranges }
  return liveWith({ departures: [ghost] })
}

/**
 * The 16:40 as a ghost bus that never started, on a line whose estimates show: its stop times count from its
 * departure time, and it departed its line's first stop at 16:41:00.
 */
const neverStarted = (): LiveResponse =>
  liveWith({
    departures: [
      {
        line: 'yellow-red',
        time: the1640.time,
        state: 'ghostBus',
        stopTimes: [60, 400, 550, 700, 850, 1200],
        ranges: [null, [390, 470], [500, 640], [640, 800], [700, 1150], [1000, 1500]],
      },
    ],
  })

/** The pin of the vehicle with this plate. */
const trackedPin = (plate: string) => within(screen.getByTestId('map')).getByRole('button', { name: new RegExp(plate) })

/** The ghost bus's pin. */
const ghostPin = () => within(screen.getByTestId('map')).getByRole('button', { name: /no signal/ })

/** Where a pin is on the map. */
const placeOf = (pin: HTMLElement) => {
  const { lng, lat } = pin.closest<HTMLElement>('[data-lat]')!.dataset
  return [Number(lng), Number(lat)]
}

/** A point of the map, to half a metre: a pin moves a frame at a time. */
const near = ([lng, lat]: Position) => [expect.closeTo(lng, 5), expect.closeTo(lat, 5)]

/** Whether a pin has a heading notch. */
const hasNotch = (pin: HTMLElement) => [...pin.querySelectorAll<HTMLElement>('*')].some(({ style }) => style.transform)

/** Opens the sheet of the stop with this name from its sign on the map. */
async function openStop(stop: string) {
  fireEvent.click(within(screen.getByTestId('map')).getByRole('button', { name: stop }))
  await after(0)
}

/** What the open stop sheet's rows read, top to bottom: each as its lines. */
const said = () =>
  screen.queryAllByRole('listitem').map((row) => [...row.querySelectorAll('p')].map((line) => line.textContent))

/** What the rows of the open vehicle sheet read, top to bottom. */
const rows = () => {
  const values = screen.queryAllByRole('definition')
  return screen.queryAllByRole('term').map((term, row) => [term.textContent, values[row]?.textContent])
}

test("a tracked bus that loses its tracking turns into a ghost pin with no heading notch, which carries on from the bus's last fix where the estimates made at it put the bus", async () => {
  live = tracking()
  await page()
  const pin = trackedPin('06 BK 1001')

  // The answer of 16:46:03, 63 s after its last fix.
  await seconds(60)
  live = lost()
  await nextAnswer()

  expect(ghostPin()).toBe(pin)
  expect(ghostPin().getAttribute('aria-label')).toBe('Sarı Ring 16:40, no signal')
  expect(hasNotch(ghostPin())).toBe(false)
  // 16:46:05: 2 m/s on from its last fix.
  await seconds(2)
  expect(placeOf(ghostPin())).toEqual(near(north(290)))
  // 16:46:42: 4 m past where Kolej is reached, and on to Makine Mühendisliği.
  await seconds(37)
  expect(placeOf(ghostPin())).toEqual(near(north(364)))
})

test('a ghost bus that lost its tracking waits at a stop by the departed times made at its last fix', async () => {
  // From its last fix it drives 2 m/s to where Kolej is reached, at 16:46:40, and departs Kolej at 16:47:30.
  live = lost({ ...the1640, stopTimes: [300, 400, 560, 678, 868, 1218], departedTimes: [450, 568, 758, 908] })
  await page()

  // 16:47:00: at Kolej, where it waits until 16:47:10.
  await seconds(120)
  expect(placeOf(ghostPin())).toEqual(near(north(400)))
  await seconds(8)
  expect(placeOf(ghostPin())).toEqual(near(north(400)))
  await seconds(7)
  expect(placeOf(ghostPin())).toEqual(near(north(410)))
})

test('its rows read as a ghost bus\'s, with no plate: the minutes to its range\'s two ends, counted from its last fix, with "no signal" under them, and "Departure 16:40."', async () => {
  live = tracking()
  await page()
  // 16:46:03. At Kolej its stop time is 16:46:40, and its range from 16:46:30 to 16:47:50.
  await seconds(60)
  live = lost()
  await nextAnswer()

  await openStop('Kolej')
  expect(said()).toEqual([['Sarı Ring', '0–2 min · no signal', 'Departure 16:40.']])
  // It has departed its line's first stop.
  await openStop('A2 Metro Çıkışı')
  expect(said()).toEqual([])
})

test("an open tracked bus's sheet goes on as the ghost bus's when the bus loses its tracking, with no plate and its Confidence at its next stop, and as the tracked bus's again on a new fix", async () => {
  live = tracking()
  await page()
  fireEvent.click(trackedPin('06 BK 1001'))
  await after(0)

  live = lost()
  await nextAnswer()

  expect(screen.getByRole('heading', { name: 'Sarı Ring' })).toBeDefined()
  expect(screen.getByText('Ghost bus · no signal')).toBeDefined()
  // Its next stop is Kolej, where its range is 80 s from end to end: half of that is 0.7 min.
  expect(rows()).toEqual([
    ['Departure', '16:40'],
    ['Confidence', 'p10–p90 ±0.7 min'],
  ])
  expect(ghostPin().getAttribute('aria-current')).toBe('true')

  live = tracking({ ...the1640, fix: { place: 170, time: '2026-10-08T16:45:05+03:00' } })
  await nextAnswer()

  expect(screen.getByText('Tracked · departed 16:40')).toBeDefined()
  expect(rows()).toContainEqual(['Plate', '06 BK 1001'])
  expect(trackedPin('06 BK 1001').getAttribute('aria-current')).toBe('true')
})

test('a ghost bus that never started is no trip: once a vehicle starts its departure, its pin goes and its open sheet closes, and the tracked bus gets a pin of its own', async () => {
  live = neverStarted()
  await page()
  const pin = ghostPin()
  fireEvent.click(pin)
  await after(0)
  expect(screen.getByText('Ghost bus · no signal')).toBeDefined()

  live = tracking()
  await nextAnswer()

  expect(trackedPin('06 BK 1001')).not.toBe(pin)
  expect(screen.queryByRole('heading', { name: 'Sarı Ring' })).toBeNull()
})

test("when its start is taken back as its vehicle goes out of view, a tracked bus's open sheet closes, and the ghost bus its departure is again gets a pin of its own", async () => {
  live = tracking()
  await page()
  const pin = trackedPin('06 BK 1001')
  fireEvent.click(pin)
  await after(0)

  live = neverStarted()
  await nextAnswer()

  expect(ghostPin()).not.toBe(pin)
  expect(screen.queryByRole('heading', { name: 'Sarı Ring' })).toBeNull()
})

test('on a line whose estimates don\'t show, a tracked bus that loses its tracking has no pin, and its rows read "running · position unknown" only at the stop passages ahead of its last fix', async () => {
  const sentence = "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show."
  // Its last fix is 50 m past Kolej.
  const { stopTimes: _, ranges: __, ...unplaced } = { ...the1640, fix: { ...the1640.fix, place: 450 } }
  const noEstimates = { 'yellow-red': { noEstimates: true as const } }
  live = { ...tracking(unplaced), lines: noEstimates }
  await page()

  live = { ...lost(unplaced), lines: noEstimates }
  await nextAnswer()

  // The map has a sign for each of the 4 stops and nothing else.
  expect(within(screen.getByTestId('map')).getAllByRole('button')).toHaveLength(4)
  await openStop('Kolej')
  expect(said()).toEqual([])
  await openStop('Makine Mühendisliği')
  expect(said()).toEqual([
    ['Sarı Ring', 'running · position unknown', 'Departure 16:40.', sentence],
    ['Kırmızı Ring', 'running · position unknown', 'Departure 16:40 as Sarı Ring.', sentence],
  ])
})
