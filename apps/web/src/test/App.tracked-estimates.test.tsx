import type { LiveResponse, LiveTrackedDeparture, Position } from '@ring/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../App.tsx'
import { liveAnswer, liveWith, pathOf } from './support/backend.ts'
import { north, outAndBack } from './support/out-and-back.ts'

vi.mock('react-map-gl/maplibre', () => import('./support/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse
/** Whether the backend answers. */
let answering: boolean
/** How long an answer of the live response is on its way to the page, in ms. */
let onItsWay: number

beforeEach(() => {
  history.pushState(null, '')
  // 16:45:00 on campus.
  vi.useFakeTimers({ now: Date.parse('2026-10-08T13:45:00Z') })
  answering = true
  onItsWay = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => {
      if (!answering) throw new TypeError('Failed to fetch')
      if (pathOf(url) !== '/live') return Response.json(outAndBack)
      const answer = liveAnswer(live, new Date(Date.now()))
      if (onItsWay > 0) await new Promise((arrived) => setTimeout(arrived, onItsWay))
      return answer
    }),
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

/** The page as it is this many seconds after it loaded: the asks in between are answered. */
const seconds = (seconds: number) => after(seconds * 1000)

/**
 * The 16:40 Sarı-Kırmızı as `06 BK 1001` drives it, on a line whose estimates show. Its latest fix is of
 * 16:45:00, 160 m along the line's path: 200 m before where Kolej is reached. Its stop times put it 2 m/s from
 * there on: at Kolej's reached mark at 16:46:40, at Makine Mühendisliği's at 16:49:10, at Doğu Yurtlar's at
 * 16:51:40, at Makine Mühendisliği's again at 16:54:10 and at A2 Metro Çıkışı's at 17:00:00.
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

const tracking = (departure: LiveTrackedDeparture): LiveResponse =>
  liveWith({ vehicles: [{ plate: departure.vehicle }], departures: [departure] })

/** The pin of the vehicle with this plate. */
const pin = (plate: string) => within(screen.getByTestId('map')).getByRole('button', { name: new RegExp(plate) })

/** Where a pin is on the map. */
const placeOf = (pin: HTMLElement) => {
  const { lng, lat } = pin.closest<HTMLElement>('[data-lat]')!.dataset
  return [Number(lng), Number(lat)]
}

/** A point of the map, to half a metre: a pin moves a frame at a time. */
const near = ([lng, lat]: Position) => [expect.closeTo(lng, 5), expect.closeTo(lat, 5)]

/** Opens the sheet of the stop with this name from its sign on the map. */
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

test('on a line whose estimates show, a tracked row leads with the minutes to its stop time, with "usually 2–3 min" under it from its range, and reads when it departed and not how many stops away the bus is', async () => {
  live = tracking(the1640)
  await page()

  // Its stop time is 16:46:40, and its range from 16:46:30 to 16:47:50.
  await openStop('Kolej')
  expect(said()).toEqual([['Sarı Ring', '2 min · usually 2–3 min', 'Departed 16:40']])

  // On Sarı Ring at 16:49:10, with a range from 16:48:20 to 16:50:40.
  await openStop('Makine Mühendisliği')
  expect(said()[0]).toEqual(['Sarı Ring', '4 min · usually 3–6 min', 'Departed 16:40'])
})

test("a tracked row counts down from the backend's time with no new fix: a minute on it reads a minute less, to both ends of its range too", async () => {
  live = tracking(the1640)
  await page()
  await openStop('Kolej')

  // 16:46:00: 40 s before its stop time, with its range from 30 s to 110 s on.
  await seconds(60)

  expect(said()).toEqual([['Sarı Ring', '1 min · usually 1–2 min', 'Departed 16:40']])
})

test('a tracked row reads "now" from where its estimates put the bus 40 m before the stop along the path, and stays while they put it more than 40 m past the stop: it drops once a fix has the bus there', async () => {
  live = tracking(the1640)
  await page()
  await openStop('Kolej')

  // 16:46:39, a second before it is 40 m before Kolej: under half a minute away reads "now" too.
  await seconds(99)
  expect(said()).toEqual([['Sarı Ring', 'now', 'Departed 16:40']])

  // 16:46:42: 4 m past where the stop is reached.
  await seconds(3)
  expect(said()).toEqual([['Sarı Ring', 'now', 'Departed 16:40']])

  // 16:47:21: its stop times put it 2 m/s on to Makine Mühendisliği, so it is 42 m past Kolej. Its latest fix is
  // still 240 m before the stop.
  await seconds(39)
  expect(said()).toEqual([['Sarı Ring', 'now', 'Departed 16:40']])

  // Its fix of 16:47:22 is 40 m past Kolej, and it drives 2 m/s on from there.
  live = tracking({
    ...the1640,
    fix: { place: 440, time: '2026-10-08T16:47:22+03:00' },
    stopTimes: [442, 442, 552, 702, 852, 1202],
    ranges: [null, null, [520, 600], [640, 800], [700, 1150], [1000, 1500]],
  })
  await seconds(3)
  expect(said()).toEqual([['Sarı Ring', 'now', 'Departed 16:40']])

  // Its fix of 16:47:25 is 41 m past.
  live = tracking({
    ...the1640,
    fix: { place: 441, time: '2026-10-08T16:47:25+03:00' },
    stopTimes: [445, 445, 555, 705, 855, 1205],
    ranges: [null, null, [520, 600], [640, 800], [700, 1150], [1000, 1500]],
  })
  await seconds(3)
  expect(said()).toEqual(['No more buses here today.'])
})

test('tracked rows are in the order of their stop times, not of their departure times, and one with no range at its stop has nothing under its minutes', async () => {
  // The 16:40 is past Makine Mühendisliği on Sarı Ring, and back there on Kırmızı Ring at 16:48:50.
  const ahead: LiveTrackedDeparture = {
    ...the1640,
    fix: { place: 800, time: '2026-10-08T16:45:00+03:00' },
    stopTimes: [300, 300, 300, 380, 530, 880],
    ranges: [null, null, null, null, null, null],
  }
  // The 16:44 is before it on Sarı Ring: there at 16:48:00, and on Kırmızı Ring at 16:53:00.
  const behind: LiveTrackedDeparture = {
    ...the1640,
    time: '2026-10-08T16:44:00+03:00',
    vehicle: '06 BK 1002',
    startedAt: '2026-10-08T16:44:10+03:00',
    fix: { place: 300, time: '2026-10-08T16:45:00+03:00' },
    stopTimes: [60, 90, 240, 390, 540, 890],
    ranges: [null, null, null, null, null, null],
  }
  live = liveWith({ vehicles: [{ plate: '06 BK 1001' }, { plate: '06 BK 1002' }], departures: [ahead, behind] })
  await page()

  await openStop('Makine Mühendisliği')

  expect(said()).toEqual([
    ['Sarı Ring', '3 min', 'Departed 16:44'],
    ['Kırmızı Ring', '4 min', 'Departed 16:40 as Sarı Ring'],
    ['Kırmızı Ring', '8 min', 'Departed 16:44 as Sarı Ring'],
  ])
})

test("a tracked pin sits where its estimates put the bus now along its line's path, and moves there between answers with no new fix, all the way to where the last stop is reached", async () => {
  live = tracking(the1640)
  await page()
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(160)))

  // 16:45:02, before the page's next ask is answered: 2 m/s on from its fix.
  await seconds(2)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(164)))

  // 16:46:42: 4 m past where Kolej is reached, and on to Makine Mühendisliği.
  await seconds(100)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(364)))

  // 17:00:00: 40 m before A2 Metro Çıkışı on the way back, where it is reached.
  await seconds(898)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(40)))

  // It stays there.
  await seconds(30)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(40)))
  // The pin moves through 15 min of frames here, which takes over 5 s when every test file runs at once.
}, 15_000)

/**
 * The 16:40 with when it departs each stop between its first and last, 40 m past the stop. From its fix it
 * drives 2 m/s to where Kolej is reached, at 16:46:40, and departs Kolej at 16:47:30. From there it drives 2 m/s
 * to where Makine Mühendisliği is reached, at 16:49:20, and departs it only 8 s later. It reaches Doğu Yurtlar
 * at 16:51:18 and departs it at 16:52:38.
 */
const waiting: LiveTrackedDeparture = {
  ...the1640,
  stopTimes: [300, 400, 560, 678, 868, 1218],
  departedTimes: [450, 568, 758, 908],
}

test("a tracked pin waits at a stop: from where the stop is reached it drives on to the stop at the speed of the stretch before, waits there, and leaves at the speed of the stretch after to be 40 m past it when the stop is departed", async () => {
  live = tracking(waiting)
  await page()

  // 16:46:50: 20 m past where Kolej is reached, at 2 m/s.
  await seconds(110)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(380)))
  // 16:47:00: at Kolej, where it waits.
  await seconds(10)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(400)))
  await seconds(8)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(400)))
  // It left at 16:47:10, to drive the 40 m on at 2 m/s.
  await seconds(7)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(410)))
  await seconds(15)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(440)))
})

test('where its times leave no time to wait at a stop, a tracked pin drives the 80 m through it at a steady speed, from where the stop is reached to where it is departed', async () => {
  live = tracking(waiting)
  await page()

  // 16:49:20: where Makine Mühendisliği is reached. 20 s to the stop at 2 m/s and 20 s from it are more than
  // the 8 s it has, so it drives the 80 m at 10 m/s.
  await seconds(260)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(660)))
  await seconds(4)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(700)))
  await seconds(2)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(720)))
  // 16:49:30: 2 s past where it is departed, on at 2 m/s.
  await seconds(4)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(744)))
  // The pin moves through 5 min of frames here, which takes a while when every test file runs at once.
}, 15_000)

test('a fix at a stop has the pin wait where the fix is, and leave in time to be 40 m past the stop when it is departed, at the speed of the stretch after', async () => {
  // 16:47:00: 10 m past Kolej, which it departs at 16:47:30.
  vi.setSystemTime(Date.parse('2026-10-08T16:47:00+03:00'))
  live = tracking({
    ...waiting,
    fix: { place: 410, time: '2026-10-08T16:47:00+03:00' },
    stopTimes: [420, 420, 560, 678, 868, 1218],
  })
  await page()

  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(410)))
  // It leaves at 16:47:15, to drive the 30 m on at 2 m/s.
  await seconds(15)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(410)))
  await seconds(5)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(420)))
  await seconds(10)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(440)))
})

test('a new fix that puts the bus elsewhere moves its pin there in a second, backwards too, and not at once', async () => {
  live = tracking(the1640)
  await page()
  await seconds(5)

  // Its fix of 16:45:06 is 150 m along: it stood for a while, and drives 2 m/s on from there.
  live = tracking({
    ...the1640,
    fix: { place: 150, time: '2026-10-08T16:45:06+03:00' },
    stopTimes: [300, 411, 561, 711, 861, 1211],
  })
  await seconds(1)
  // The pin is where the old estimates had the bus as the answer arrives, and half a second on it is halfway
  // back to where the new ones have it at 16:45:07.
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(172)))
  await after(500)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(162)))
  await after(500)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(152)))
  await seconds(1)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(154)))

  // Its fix of 16:45:09 is 170 m along, 14 m ahead of the pin.
  live = tracking({
    ...the1640,
    fix: { place: 170, time: '2026-10-08T16:45:09+03:00' },
    stopTimes: [300, 404, 554, 704, 854, 1204],
  })
  await seconds(1)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(156)))
  await after(500)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(164)))
  await after(500)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(172)))
})

const grey = (pin: HTMLElement) => pin.dataset.stale === 'true'

test('a pin stops where it is once the newest answer is 10 s old, and the next answer moves it to where its estimates put the bus by then', async () => {
  live = tracking(the1640)
  await page()

  answering = false
  await seconds(9)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(178)))
  expect(grey(pin('06 BK 1001'))).toBe(false)

  await seconds(1)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(180)))
  expect(grey(pin('06 BK 1001'))).toBe(true)
  await seconds(20)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(180)))

  // The ask of 16:45:33 is answered.
  answering = true
  await seconds(3)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(180)))
  expect(grey(pin('06 BK 1001'))).toBe(false)
  await seconds(1)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(228)))
})

/** What a pin is filled with. */
const fillOf = (pin: HTMLElement) =>
  [...pin.querySelectorAll<HTMLElement>('*')].flatMap(({ style }) => style.backgroundColor || [])

/** Which way a pin's heading notch points, in degrees clockwise from north. */
const headingOf = (pin: HTMLElement) =>
  [...pin.querySelectorAll<HTMLElement>('*')]
    .flatMap(({ style }) => /rotate\((.+)deg\)/.exec(style.transform)?.[1] ?? [])
    .map(Number)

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

test("a tracked bus whose estimates put it on its line's next section is on that section with no new fix: its pin has the section's colour and name and points the way its path runs, and its sheet and route line are that section's", async () => {
  // Its fix of 16:45:00 is 900 m along, 100 m before Kırmızı Ring starts, and it drives 2 m/s on.
  live = tracking({
    ...the1640,
    fix: { place: 900, time: '2026-10-08T16:45:00+03:00' },
    stopTimes: [300, 300, 300, 330, 480, 830],
  })
  await page()
  fireEvent.click(pin('Sarı Ring 06 BK 1001'))
  await after(0)
  expect(fillOf(pin('06 BK 1001'))).toEqual(['rgb(255, 255, 87)'])
  expect(headingOf(pin('06 BK 1001'))).toEqual([expect.closeTo(0, 1)])
  expect(screen.getByRole('heading', { name: 'Sarı Ring' })).toBeDefined()
  expect(routeLines()).toEqual([{ color: '#FFFF57', path: [near(north(900)), near(north(1000))] }])

  // 16:46:00: 20 m into Kırmızı Ring, which runs back south.
  await seconds(60)

  expect(pin('Kırmızı Ring 06 BK 1001').getAttribute('aria-current')).toBe('true')
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(980)))
  expect(fillOf(pin('06 BK 1001'))).toEqual(['rgb(255, 0, 0)'])
  expect(Math.abs(headingOf(pin('06 BK 1001'))[0])).toBeCloseTo(180, 1)
  expect(screen.getByRole('heading', { name: 'Kırmızı Ring' })).toBeDefined()
  expect(routeLines()).toEqual([{ color: '#FF0000', path: [near(north(980)), near(north(0))] }])
})

test("an answer that was longer on its way than the one before doesn't hold the pin back: the page reads the backend's time as it did while the answer's time, which is to the second, agrees with that", async () => {
  live = tracking(the1640)
  await page()

  // The answer of 16:45:03 arrives 0.7 s later.
  onItsWay = 700
  await after(3_700)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(167.4)))

  await seconds(1)
  expect(placeOf(pin('06 BK 1001'))).toEqual(near(north(169.4)))
})
