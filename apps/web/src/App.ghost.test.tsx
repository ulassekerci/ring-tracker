import type { LiveResponse, LiveUnstartedDeparture, Position } from '@ring/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { north, outAndBack } from './test/out-and-back.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse

beforeEach(() => {
  history.pushState(null, '')
  // 16:45:00 on campus, unless a test sets the clock before it loads the page.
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
  localStorage.clear()
})

const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** The page, loaded at this time on 8 October, with what the live response has on it. */
async function page(clock = '16:45:00') {
  vi.setSystemTime(Date.parse(`2026-10-08T${clock}+03:00`))
  render(<App />)
  await after(0)
}

/** The page as it is this many seconds on: the asks in between are answered. */
const seconds = (seconds: number) => after(seconds * 1000)

/**
 * The 16:40 Sarı-Kırmızı as a ghost bus, on a line whose estimates show. Its stop times have it depart A2 Metro
 * Çıkışı at 16:41:00, 40 m along the line's path, and drive 2 m/s from there: at Kolej's reached mark at
 * 16:43:40, at Makine Mühendisliği's at 16:46:10, at Doğu Yurtlar's at 16:48:40, at Makine Mühendisliği's again
 * at 16:51:10 and at A2 Metro Çıkışı's at 16:57:00.
 *
 * Its ranges: at A2 Metro Çıkışı from 16:40:50 to 16:41:26, at Kolej from 16:43:20 to 16:44:20, at Makine
 * Mühendisliği from 16:45:40 to 16:48:28, at Doğu Yurtlar from 16:47:30 to 16:51:06, at Makine Mühendisliği
 * again from 16:49:40 to 16:54:40, and at A2 Metro Çıkışı from 16:54:30 to 17:03:20.
 */
const the1640: LiveUnstartedDeparture = {
  line: 'yellow-red',
  time: '2026-10-08T16:40:00+03:00',
  state: 'ghostBus',
  stopTimes: [60, 220, 370, 520, 670, 1020],
  ranges: [
    [50, 86],
    [200, 260],
    [340, 508],
    [450, 666],
    [580, 880],
    [870, 1400],
  ],
}

const ghost = (departure: LiveUnstartedDeparture = the1640): LiveResponse => liveWith({ departures: [departure] })

/** The 16:40 with another range, or none, at the stop at a position in its line's stop order. */
const withRange = (at: number, range: [from: number, to: number] | null): LiveUnstartedDeparture => ({
  ...the1640,
  ranges: the1640.ranges!.map((given, position) => (position === at ? range : given)),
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

test('a ghost bus\'s row leads with the minutes to its stop time, with "usually 1–3 min" under it from its range, and reads "Departure 16:40, no signal." over the two stops the bus is probably between: a Kırmızı row names the departure by Sarı Ring', async () => {
  live = ghost()
  await page()

  await openStop('Makine Mühendisliği')

  // Kolej's range has ended, and Makine Mühendisliği's is the first that hasn't begun.
  expect(said()).toEqual([
    ['Sarı Ring', '1 min · usually 1–3 min', 'Departure 16:40, no signal.', 'Probably between Kolej and Makine Mühendisliği.'],
    [
      'Kırmızı Ring',
      '6 min · usually 5–10 min',
      'Departure 16:40 as Sarı Ring, no signal.',
      'Probably between Kolej and Makine Mühendisliği.',
    ],
  ])
})

test("a ghost bus's row counts down with no new answer's help, it reads \"now\" once its stop time is under half a minute away with its range still under it, an end of the range that has passed reads 0, \"now\" has nothing under it once the late end is under half a minute away, and the row drops once that end has passed: between a stop and the same stop again the bus is near it", async () => {
  live = ghost()
  await page()
  await openStop('Makine Mühendisliği')
  const sariRow = () => said().find(([name]) => name === 'Sarı Ring')

  // 16:47:00: its range on Sarı Ring began 80 s ago and ends in 88 s, and its stop time has passed. Makine
  // Mühendisliği's range has begun, so the first that hasn't is Doğu Yurtlar's.
  await seconds(120)
  expect(sariRow()).toEqual([
    'Sarı Ring',
    'now · usually 0–1 min',
    'Departure 16:40, no signal.',
    'Probably between Kolej and Doğu Yurtlar.',
  ])

  // 16:48:27, a second before its late end. Doğu Yurtlar's range has begun too.
  await seconds(87)
  expect(sariRow()).toEqual([
    'Sarı Ring',
    'now',
    'Departure 16:40, no signal.',
    'Probably between Kolej and Makine Mühendisliği.',
  ])

  // The next answer is of 16:48:30. The last range that has ended is Makine Mühendisliği's on Sarı Ring, and
  // the first that hasn't begun is the same stop's on Kırmızı Ring.
  await seconds(3)
  expect(said()).toEqual([
    [
      'Kırmızı Ring',
      '3 min · usually 1–6 min',
      'Departure 16:40 as Sarı Ring, no signal.',
      'Probably near Makine Mühendisliği.',
    ],
  ])
})

test('a ghost bus\'s range more than 6 min wide, by the minutes its row reads, gets a "!" next to it', async () => {
  // At Makine Mühendisliği on Kırmızı Ring its range is from 16:49:20 to 16:56:40, which reads 4 and 12 min on.
  // On Sarı Ring it reads 1 and 3.
  live = ghost(withRange(4, [560, 1000]))
  await page()

  await openStop('Makine Mühendisliği')

  expect(said().map(([, leads]) => leads)).toEqual(['1 min · usually 1–3 min', '6 min · usually 4–12 min !'])
})

test('a ghost bus\'s row at a stop passage it has no range at leads with its likely time alone, and drops once that has passed', async () => {
  live = ghost(withRange(2, null))
  await page()
  await openStop('Makine Mühendisliği')
  expect(said()[0]).toEqual([
    'Sarı Ring',
    '1 min',
    'Departure 16:40, no signal.',
    'Probably between Kolej and Doğu Yurtlar.',
  ])

  // 16:46:12: its stop time was 16:46:10.
  await seconds(72)
  expect(said().map(([name]) => name)).toEqual(['Kırmızı Ring'])
})

test('on a line whose estimates don\'t show, a ghost bus has no stop times: its row reads "running · position unknown" at every stop for as long as the response holds it, and it has no pin', async () => {
  const { stopTimes: _, ranges: __, ...unplaced } = the1640
  live = liveWith({ departures: [unplaced], lines: { 'yellow-red': { noEstimates: true } } })
  await page()
  const sentence = "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show."
  const rows = [
    ['Sarı Ring', 'running · position unknown', 'Departure 16:40, no signal.', sentence],
    ['Kırmızı Ring', 'running · position unknown', 'Departure 16:40 as Sarı Ring, no signal.', sentence],
  ]

  await openStop('Makine Mühendisliği')
  expect(said()).toEqual(rows)
  // 17:10:00, long after a trip takes.
  await seconds(1500)
  expect(said()).toEqual(rows)
  await openStop('Kolej')
  expect(said()).toEqual([rows[0]])

  // The map has a dot for each of the 4 stops and nothing else.
  expect(within(screen.getByTestId('map')).getAllByRole('button')).toHaveLength(4)
})

/** The ghost bus's pin. */
const pin = () => within(screen.getByTestId('map')).getByRole('button', { name: /no signal/ })

/** Where a pin is on the map. */
const placeOf = (pin: HTMLElement) => {
  const { lng, lat } = pin.closest<HTMLElement>('[data-lat]')!.dataset
  return [Number(lng), Number(lat)]
}

/** A point of the map, to half a metre: a pin moves a frame at a time. */
const near = ([lng, lat]: Position) => [expect.closeTo(lng, 5), expect.closeTo(lat, 5)]

/** What a pin is filled with. */
const fillOf = (pin: HTMLElement) =>
  [...pin.querySelectorAll<HTMLElement>('*')].flatMap(({ style }) => style.backgroundColor || [])

/** Whether a pin has a heading notch. */
const hasNotch = (pin: HTMLElement) => [...pin.querySelectorAll<HTMLElement>('*')].some(({ style }) => style.transform)

test("a ghost bus has a pin in its section's colour with no heading notch, where its stop times put the bus now along its line's path, counted from its departure time: it moves there between answers, on to the next section and all the way to where the last stop is reached", async () => {
  live = ghost()
  // Half a minute after its departure time it is halfway to where A2 Metro Çıkışı is departed, 40 m along.
  await page('16:40:30')
  expect(pin().getAttribute('aria-label')).toBe('Sarı Ring 16:40, no signal')
  expect(placeOf(pin())).toEqual(near(north(20)))
  expect(fillOf(pin())).toEqual(['rgb(255, 255, 87)'])
  expect(hasNotch(pin())).toBe(false)

  // 16:45:00: 80 s past where Kolej is reached, 360 m along, at 2 m/s.
  await seconds(270)
  expect(placeOf(pin())).toEqual(near(north(520)))
  // Before the page's next ask is answered.
  await seconds(2)
  expect(placeOf(pin())).toEqual(near(north(524)))

  // 16:50:00: 80 s past where Doğu Yurtlar is reached, 960 m along, so 120 m into Kırmızı Ring on the way back.
  await seconds(298)
  expect(pin().getAttribute('aria-label')).toBe('Kırmızı Ring 16:40, no signal')
  expect(placeOf(pin())).toEqual(near(north(880)))
  expect(fillOf(pin())).toEqual(['rgb(255, 0, 0)'])

  // 16:57:00: 40 m before A2 Metro Çıkışı on the way back, where it is reached. It stays there.
  await seconds(420)
  expect(placeOf(pin())).toEqual(near(north(40)))
  await seconds(30)
  expect(placeOf(pin())).toEqual(near(north(40)))
  // The pin moves through 17 min of frames here, which takes over 5 s when every test file runs at once.
}, 15_000)

/** Opens the ghost bus's sheet from its pin. */
async function openGhost() {
  fireEvent.click(pin())
  await after(0)
}

/** What the rows of the open vehicle sheet read, top to bottom. */
const rows = () => {
  const values = screen.queryAllByRole('definition')
  return screen.queryAllByRole('term').map((term, row) => [term.textContent, values[row]?.textContent])
}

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

test("a ghost bus's pin opens its sheet, titled by the section it is on, with its Departure, the stops it is Probably between and its Confidence, and no plate: the pin gets a ring, and the map draws what is left of that section from the pin", async () => {
  live = ghost()
  await page()

  await openGhost()

  expect(screen.getByRole('heading', { name: 'Sarı Ring' })).toBeDefined()
  expect(screen.getByText('Ghost bus · no signal')).toBeDefined()
  // Its next stop is Makine Mühendisliği, where its range is 168 s from end to end: half of that is 1.4 min.
  expect(rows()).toEqual([
    ['Departure', '16:40'],
    ['Probably between', 'Kolej and Makine Mühendisliği'],
    ['Confidence', 'p10–p90 ±1.4 min'],
  ])
  expect(pin().getAttribute('aria-current')).toBe('true')
  expect(routeLines()).toEqual([{ color: '#FFFF57', path: [near(north(520)), near(north(1000))] }])
})

test("Probably between runs from the line's first stop until a range has ended and to its last once none is still to begin, and the Confidence is of the first stop a rider can board whose likely time hasn't passed, and of the last such stop once none is left", async () => {
  live = ghost()
  // No range has ended, and the bus has still to depart A2 Metro Çıkışı, where its range is 36 s wide.
  await page('16:40:30')
  await openGhost()
  expect(rows().slice(1)).toEqual([
    ['Probably between', 'A2 Metro Çıkışı and Kolej'],
    ['Confidence', 'p10–p90 ±0.3 min'],
  ])

  // 16:46:30: its likely time at Makine Mühendisliği has passed, though its range there hasn't ended. The next
  // stop is Doğu Yurtlar, where its range is 216 s wide and hasn't begun.
  await seconds(360)
  expect(rows().slice(1)).toEqual([
    ['Probably between', 'Kolej and Doğu Yurtlar'],
    ['Confidence', 'p10–p90 ±1.8 min'],
  ])

  // 16:56:00: every range but the last stop's has ended, and that one has begun. A rider can't board there, so
  // the Confidence stays that of Makine Mühendisliği on Kırmızı Ring, where its range was 300 s wide.
  await seconds(570)
  expect(rows().slice(1)).toEqual([
    ['Probably between', 'Makine Mühendisliği and A2 Metro Çıkışı'],
    ['Confidence', 'p10–p90 ±2.5 min'],
  ])
  // The pin moves through 15 min of frames here, which takes over 5 s when every test file runs at once.
}, 15_000)

test('the Confidence gets a "!" when its stop\'s row has one, and the sheet has no Confidence when the ghost bus has no range at that stop', async () => {
  // 16:49:00: its next stop is Makine Mühendisliği on Kırmızı Ring, where its range is from 16:49:20 to 16:56:40.
  live = ghost(withRange(4, [560, 1000]))
  await page('16:49:00')
  await openStop('Makine Mühendisliği')
  expect(said().map(([, leads]) => leads)).toEqual(['2 min · usually 0–8 min !'])

  await openGhost()
  expect(rows().at(-1)).toEqual(['Confidence', 'p10–p90 ±3.7 min !'])

  live = ghost(withRange(4, null))
  await seconds(3)
  expect(rows().map(([term]) => term)).toEqual(['Departure', 'Probably between'])
})

test('once the response holds a ghost bus no more, as when it is finished, its pin goes and its sheet closes', async () => {
  live = ghost()
  await page()
  await openGhost()

  live = liveWith()
  await seconds(3)

  expect(within(screen.getByTestId('map')).queryByRole('button', { name: /no signal/ })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Sarı Ring' })).toBeNull()
  expect(routeLines()).toEqual([])
})
