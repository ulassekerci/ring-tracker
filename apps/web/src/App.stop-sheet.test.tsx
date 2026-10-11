import type { LiveDeparture, LiveResponse, LiveUnstartedDeparture } from '@ring/types'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf } from './test/backend.ts'
import { sixLines } from './test/six-lines.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse

/** The backend's clock: 17:50 on Thursday 8 October, unless a test sets it. */
let backendTime: Date

/** Whether the backend answers an ask for the live response. */
let reachable: boolean

beforeEach(() => {
  history.pushState(null, '')
  live = liveWith()
  backendTime = new Date('2026-10-08T17:50:00+03:00')
  reachable = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => {
      if (pathOf(url) !== '/live') return Response.json(sixLines)
      if (!reachable) throw new TypeError('Failed to fetch')
      return liveAnswer(live, backendTime)
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** A departure of 8 October, from its line's id and its departure time as HH:MM. */
const departure = (
  line: string,
  time: string,
  state: LiveUnstartedDeparture['state'] = 'notDeparted',
): LiveUnstartedDeparture => ({
  line,
  time: `2026-10-08T${time}:00+03:00`,
  state,
})

/** What the response says of a line while no line shows estimates. */
const noEstimates = { noEstimates: true } as const

/** Opens the page, and the sheet of the stop with this name from its dot on the map. */
async function openSheet(stop: string) {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await within(screen.getByTestId('map')).findByRole('button', { name: stop }))
  await screen.findByRole('heading', { name: stop })
}

/**
 * What the open stop sheet says under its title, top to bottom: a row as its lines, and anything else as its
 * text.
 */
function said() {
  const sheet = screen.getByRole('heading', { level: 2 }).closest('section')!
  return [...sheet.querySelectorAll('li, h3, p')]
    .filter((part) => part.matches('li') || !part.closest('li'))
    .map((part) =>
      part.matches('li') ? [...part.querySelectorAll('p')].map((line) => line.textContent) : part.textContent,
    )
}

/** Waits until the open stop sheet says this. */
const says = (expected: ReturnType<typeof said>) => waitFor(() => expect(said()).toEqual(expected))

test('a departure that has not departed sits under "Not departed yet": its row names its line, and reads when it departs the line\'s first stop', async () => {
  live = liveWith({ departures: [departure('blue', '19:00')], lines: { blue: noEstimates } })

  await openSheet('Makine Mühendisliği')

  await says([
    'Not departed yet',
    ['Lacivert Ring', 'departs Doğu Yurtlar at 19:00', "Estimates for Lacivert Ring aren't reliable enough to show."],
  ])
})

test('a ghost bus\'s row reads "running · position unknown" above the heading, and the ghost bus has no pin', async () => {
  backendTime = new Date('2026-10-08T18:05:00+03:00')
  live = liveWith({
    departures: [departure('blue', '18:00', 'ghostBus'), departure('blue', '18:30')],
    lines: { blue: noEstimates },
  })

  await openSheet('Makine Mühendisliği')

  await says([
    [
      'Lacivert Ring',
      'running · position unknown',
      'Departure 18:00, no signal.',
      "Estimates for Lacivert Ring aren't reliable enough to show.",
    ],
    'Not departed yet',
    ['Lacivert Ring', 'departs Doğu Yurtlar at 18:30', "Estimates for Lacivert Ring aren't reliable enough to show."],
  ])
  // The map has a dot for each of the 36 stops and nothing else.
  expect(within(screen.getByTestId('map')).getAllByRole('button')).toHaveLength(36)
})

test('with no departure left to depart, the sheet has no "Not departed yet" heading', async () => {
  backendTime = new Date('2026-10-08T20:05:00+03:00')
  live = liveWith({ departures: [departure('blue', '20:00', 'ghostBus')], lines: { blue: noEstimates } })

  await openSheet('Makine Mühendisliği')

  await says([
    [
      'Lacivert Ring',
      'running · position unknown',
      'Departure 20:00, no signal.',
      "Estimates for Lacivert Ring aren't reliable enough to show.",
    ],
  ])
})

test('a stop that no departure left today serves reads "No more buses here today."', async () => {
  live = liveWith({ departures: [departure('brown', '18:20')], lines: { brown: noEstimates } })

  await openSheet('Kolej')

  await says(['No more buses here today.'])
})

/** What each row of the open stop sheet is named, top to bottom. */
const rowNames = () => said().flatMap((part) => (Array.isArray(part) ? [part[0]] : []))

// One departure of a line, and the rows it has at some of the line's stops.
test.each<[line: string, stop: string, rows: string[]]>([
  // Its first stop is also its trip's end, which gets no row.
  ['yellow-red', 'A2 Metro Çıkışı', ['Sarı Ring']],
  ['yellow-red', 'Kolej', ['Sarı Ring']],
  // An out-and-back adds no row.
  ['yellow-red', 'Havacılık ve Uzay Mühendisliği', ['Sarı Ring']],
  // Its trip passes these twice, once on each section.
  ['yellow-red', 'Makine Mühendisliği', ['Sarı Ring', 'Kırmızı Ring']],
  ['yellow-red', 'Mimarlık', ['Sarı Ring', 'Kırmızı Ring']],
  ['yellow-red', 'Ziraat Bankası', ['Sarı Ring']],
  // Where its two sections meet is one stop passage, named by the section the vehicle departs on.
  ['yellow-red', 'Doğu Yurtlar', ['Kırmızı Ring']],
  ['yellow-red', 'Garajlar', ['Kırmızı Ring']],
  ['brown', 'A1 Kapısı', ['Kahverengi Ring']],
  ['brown', 'Makine Mühendisliği', ['Kahverengi Ring']],
  ['brown', 'YDYO', ['Kahverengi Ring']],
  ['blue', 'Doğu Yurtlar', ['Lacivert Ring']],
  ['blue', 'Havacılık ve Uzay Mühendisliği', ['Lacivert Ring']],
  ['blue', 'Ziraat Bankası', ['Lacivert Ring']],
  ['purple', 'A1 Kapısı', ['Mor Ring']],
  ['purple', 'Doğu Yurtlar', ['Mor Ring']],
  ['purple', 'Havacılık ve Uzay Mühendisliği', ['Mor Ring']],
  ['purple', 'Devrim Kavşağı KKM Tarafı', ['Mor Ring']],
  ['gray-day', 'A2 Metro Çıkışı', ['Gri Ring Sabah']],
  // Its section passes these twice: each row says where the vehicle is heading.
  ['gray-day', 'İsa Demiray', ['Gri Ring Sabah to Doğu Yurtlar', 'Gri Ring Sabah to A2 Metro Çıkışı']],
  [
    'gray-day',
    'Havacılık ve Uzay Mühendisliği',
    ['Gri Ring Sabah to Doğu Yurtlar', 'Gri Ring Sabah to A2 Metro Çıkışı'],
  ],
  ['gray-day', 'Teknokent Karşısı', ['Gri Ring Sabah to Doğu Yurtlar', 'Gri Ring Sabah to A2 Metro Çıkışı']],
  ['gray-day', 'İİBF', ['Gri Ring Sabah to Doğu Yurtlar', 'Gri Ring Sabah to A2 Metro Çıkışı']],
  // A row at a stop it passes once carries no headsign.
  ['gray-day', 'Teknokent', ['Gri Ring Sabah']],
  ['gray-day', 'YDYO', ['Gri Ring Sabah']],
  ['gray-day', 'Doğu Yurtlar', ['Gri Ring Sabah']],
  ['gray-day', 'A1 Kapısı', ['Gri Ring Sabah']],
  ['gray-night', 'A2 Metro Çıkışı', ['Gri Ring Akşam']],
  ['gray-night', 'İsa Demiray Karşısı', ['Gri Ring Akşam to Doğu Yurtlar', 'Gri Ring Akşam to A2 Metro Çıkışı']],
  [
    'gray-night',
    'Havacılık ve Uzay Mühendisliği',
    ['Gri Ring Akşam to Doğu Yurtlar', 'Gri Ring Akşam to A2 Metro Çıkışı'],
  ],
  // Gri Akşam passes these once, where Gri Sabah passes them twice.
  ['gray-night', 'İİBF', ['Gri Ring Akşam']],
  ['gray-night', 'Teknokent Karşısı', ['Gri Ring Akşam']],
  ['gray-night', 'Gıda Mühendisliği', ['Gri Ring Akşam']],
])('a departure of %s has a row for each stop passage a rider can board at %s: %j', async (line, stop, rows) => {
  live = liveWith({ departures: [departure(line, '19:00')], lines: { [line]: noEstimates } })

  await openSheet(stop)

  await waitFor(() => expect(rowNames()).toEqual(rows))
})

test("a Kırmızı row names its departure by the line's first section, and a Sarı row doesn't", async () => {
  backendTime = new Date('2026-10-08T16:45:00+03:00')
  live = liveWith({
    departures: [departure('yellow-red', '16:40', 'ghostBus'), departure('yellow-red', '17:05')],
    lines: { 'yellow-red': noEstimates },
  })
  const sentence = "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show."

  await openSheet('Makine Mühendisliği')

  await says([
    ['Sarı Ring', 'running · position unknown', 'Departure 16:40, no signal.', sentence],
    ['Kırmızı Ring', 'running · position unknown', 'Departure 16:40 as Sarı Ring, no signal.', sentence],
    'Not departed yet',
    ['Sarı Ring', 'departs A2 Metro Çıkışı at 17:05', sentence],
    ['Kırmızı Ring', 'departs A2 Metro Çıkışı at 17:05 as Sarı Ring', sentence],
  ])
})

test('where its two sections meet, a Sarı-Kırmızı departure has one row, and it reads as a Kırmızı row', async () => {
  live = liveWith({ departures: [departure('yellow-red', '18:05')], lines: { 'yellow-red': noEstimates } })

  await openSheet('Doğu Yurtlar')

  await says([
    'Not departed yet',
    [
      'Kırmızı Ring',
      'departs A2 Metro Çıkışı at 18:05 as Sarı Ring',
      "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show.",
    ],
  ])
})

test("only a row of a line whose estimates don't show says so", async () => {
  live = liveWith({
    departures: [departure('brown', '19:40'), departure('purple', '20:30')],
    lines: { brown: noEstimates, purple: {} },
  })

  await openSheet('İİBF')

  await says([
    'Not departed yet',
    ['Kahverengi Ring', 'departs A1 Kapısı at 19:40', "Estimates for Kahverengi Ring aren't reliable enough to show."],
    ['Mor Ring', 'departs A1 Kapısı at 20:30'],
  ])
})

test('the rows are every departure left today that serves the stop, in the order they depart', async () => {
  backendTime = new Date('2026-10-08T19:35:00+03:00')
  live = liveWith({
    departures: [
      departure('blue', '19:30', 'ghostBus'),
      departure('brown', '19:40'),
      departure('blue', '20:00'),
      departure('brown', '20:00'),
      departure('purple', '20:30'),
      departure('purple', '21:10'),
    ],
    lines: { brown: noEstimates, blue: noEstimates, purple: noEstimates },
  })

  await openSheet('İİBF')

  // Lacivert doesn't pass İİBF.
  await says([
    'Not departed yet',
    ['Kahverengi Ring', 'departs A1 Kapısı at 19:40', "Estimates for Kahverengi Ring aren't reliable enough to show."],
    ['Kahverengi Ring', 'departs A1 Kapısı at 20:00', "Estimates for Kahverengi Ring aren't reliable enough to show."],
    ['Mor Ring', 'departs A1 Kapısı at 20:30', "Estimates for Mor Ring aren't reliable enough to show."],
    ['Mor Ring', 'departs A1 Kapısı at 21:10', "Estimates for Mor Ring aren't reliable enough to show."],
  ])
})

/** A Kahverengi departure's stop times: a minute to depart A1 Kapısı, and two more to each stop after it. */
const brownTimes = [60, 180, 300, 420, 540, 660, 780, 900, 1020, 1140, 1260, 1380]

/** A Kahverengi departure of 8 October that has its stop times, as on a line whose estimates show. */
const brown = (time: string, state?: LiveUnstartedDeparture['state']): LiveUnstartedDeparture => ({
  ...departure('brown', time, state),
  stopTimes: brownTimes,
})

test('under "Not departed yet", a row leads with the minutes to the stop while the bus is within an hour of it and with "~19:03" when it is later, over when it departs', async () => {
  backendTime = new Date('2026-10-08T18:00:00+03:00')
  live = liveWith({ departures: [brown('18:20'), brown('18:57'), brown('19:00')] })

  // İİBF is Kahverengi's second stop: 3 min after the departure time.
  await openSheet('İİBF')

  await says([
    'Not departed yet',
    ['Kahverengi Ring', '23 min · departs 18:20'],
    ['Kahverengi Ring', '60 min · departs 18:57'],
    ['Kahverengi Ring', '~19:03 · departs 19:00'],
  ])
})

test('a ghost bus\'s row leads with no time though its departure has stop times: it reads "running · position unknown"', async () => {
  backendTime = new Date('2026-10-08T18:22:00+03:00')
  live = liveWith({ departures: [brown('18:20', 'ghostBus'), brown('18:40')] })

  await openSheet('İİBF')

  await says([
    ['Kahverengi Ring', 'running · position unknown', 'Departure 18:20, no signal.'],
    'Not departed yet',
    ['Kahverengi Ring', '21 min · departs 18:40'],
  ])
})

test("the minutes count down from the backend's time in each answer, not from the phone's clock, and stand still while no answer comes", async () => {
  // The phone's clock is 7 min fast.
  vi.useFakeTimers({ now: Date.parse('2026-10-08T18:07:00+03:00') })
  const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  backendTime = new Date('2026-10-08T18:00:00+03:00')
  live = liveWith({ departures: [brown('18:20')] })
  render(<App />)
  await after(0)
  fireEvent.click(within(screen.getByTestId('map')).getByRole('button', { name: 'İİBF' }))
  expect(said()).toEqual(['Not departed yet', ['Kahverengi Ring', '23 min · departs 18:20']])

  // The bus is 21 min 40 s from İİBF at 18:01:20.
  backendTime = new Date('2026-10-08T18:01:20+03:00')
  await after(3_000)
  expect(said()).toEqual(['Not departed yet', ['Kahverengi Ring', '22 min · departs 18:20']])

  // Half a minute on it is 21 min 10 s from it. The row is grey by then, and says what it said.
  reachable = false
  await after(30_000)
  expect(said()).toEqual(['Not departed yet', ['Kahverengi Ring', '22 min · departs 18:20']])
})

test('the rows are in the order their buses are likely at the stop, and a row with no such time is placed by its departure time', async () => {
  backendTime = new Date('2026-10-08T18:00:00+03:00')
  /** A Lacivert departure's stop times: five minutes to each stop, which puts Makine Mühendisliği at 25 min. */
  const blueTimes = Array.from({ length: 21 }, (_, position) => position * 300)
  live = liveWith({
    departures: [
      { ...departure('blue', '18:30'), stopTimes: blueTimes },
      brown('18:40'),
      // It has no profile.
      departure('blue', '18:45'),
    ],
  })

  // Kahverengi is there 13 min after its departure time.
  await openSheet('Makine Mühendisliği')

  await says([
    'Not departed yet',
    ['Lacivert Ring', 'departs Doğu Yurtlar at 18:45'],
    ['Kahverengi Ring', '53 min · departs 18:40'],
    ['Lacivert Ring', '55 min · departs 18:30'],
  ])
})

/** What the response says of a line that is finished, with its next first departure on a service day. */
const finished = (serviceDay?: string, time?: string) => ({
  noEstimates: true as const,
  finished: true as const,
  ...(serviceDay !== undefined && { nextFirstDeparture: { serviceDay, time: `${serviceDay}T${time}:00+03:00` } }),
})

test('a line finished for today says so under the rows, with its next first departure, at the stops it serves', async () => {
  backendTime = new Date('2026-10-08T20:20:00+03:00')
  live = liveWith({
    departures: [departure('purple', '20:30')],
    lines: {
      'yellow-red': finished('2026-10-09', '09:00'),
      brown: finished('2026-10-09', '18:20'),
      blue: finished('2026-10-09', '18:00'),
      purple: noEstimates,
      // A line that doesn't run today isn't mentioned.
      'gray-day': noEstimates,
      'gray-night': noEstimates,
    },
  })

  await openSheet('İİBF')

  // Lacivert doesn't pass İİBF.
  await says([
    'Not departed yet',
    ['Mor Ring', 'departs A1 Kapısı at 20:30', "Estimates for Mor Ring aren't reliable enough to show."],
    'Sarı-Kırmızı Ring finished for today · first tomorrow 09:00',
    'Kahverengi Ring finished for today · first tomorrow 18:20',
  ])
})

test('a finished line names the service day its next first departure is on: "first tomorrow", or "next" and the day with its date', async () => {
  // Friday evening.
  backendTime = new Date('2026-10-09T17:50:00+03:00')
  live = liveWith({ lines: { 'yellow-red': finished('2026-10-12', '09:00') } })

  await openSheet('Kolej')

  await says(['No more buses here today.', 'Sarı-Kırmızı Ring finished for today · next Mon 12 Oct 09:00'])
})

test('after midnight, "today" and "tomorrow" are still service days', async () => {
  // Friday on the calendar, and Thursday's service day until 06:00.
  backendTime = new Date('2026-10-09T00:55:00+03:00')
  live = liveWith({ lines: { purple: finished('2026-10-09', '20:30') } })

  await openSheet('A1 Kapısı')

  await says(['No more buses here today.', 'Mor Ring finished for today · first tomorrow 20:30'])
})

test('a finished line with no next first departure says only that it is finished', async () => {
  live = liveWith({ lines: { 'yellow-red': finished() } })

  await openSheet('Kolej')

  await says(['No more buses here today.', 'Sarı-Kırmızı Ring finished for today'])
})

test('once the newest answer is 10 s old the sheet turns grey, at 60 s its rows go, and the next answer brings them back', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-10-08T14:50:00Z') })
  const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  /** Whether what the sheet says of the live response shows grey. */
  const grey = () => screen.getByText('Not departed yet').closest<HTMLElement>('[data-stale]')?.dataset.stale === 'true'
  live = liveWith({
    departures: [departure('purple', '20:30')],
    lines: { purple: noEstimates, 'yellow-red': finished('2026-10-09', '09:00') },
  })
  const shown = [
    'Not departed yet',
    ['Mor Ring', 'departs A1 Kapısı at 20:30', "Estimates for Mor Ring aren't reliable enough to show."],
    'Sarı-Kırmızı Ring finished for today · first tomorrow 09:00',
  ]
  render(<App />)
  await after(0)
  fireEvent.click(within(screen.getByTestId('map')).getByRole('button', { name: 'Makine Mühendisliği' }))
  expect(said()).toEqual(shown)
  expect(grey()).toBe(false)

  reachable = false
  await after(9_900)
  expect(grey()).toBe(false)
  await after(100)
  expect(said()).toEqual(shown)
  expect(grey()).toBe(true)

  // The stop's name stays.
  await after(50_000)
  expect(said()).toEqual([])
  expect(screen.getByRole('heading', { name: 'Makine Mühendisliği' })).toBeDefined()

  reachable = true
  await after(3_000)
  expect(said()).toEqual(shown)
  expect(grey()).toBe(false)
})
