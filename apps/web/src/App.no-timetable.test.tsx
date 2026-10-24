import type { LiveDay, LiveResponse } from '@ring/types'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'
import { liveAnswer, liveWith, pathOf, vehicle } from './test/backend.ts'
import { sixLines } from './test/six-lines.ts'

vi.mock('react-map-gl/maplibre', () => import('./test/map-stand-in.tsx'))

/** What the backend holds as the live response. */
let live: LiveResponse

/** The backend's clock. */
let backendTime: Date

beforeEach(() => {
  history.pushState(null, '')
  live = liveWith()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) => (pathOf(url) === '/live' ? liveAnswer(live, backendTime) : Response.json(sixLines))),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** What the response says of Wednesday 28 October 2026, Cumhuriyet Bayramı. The timetable is back on Friday. */
const holiday: LiveDay = {
  today: {
    kind: 'holiday',
    name: 'Cumhuriyet Bayramı',
    back: {
      serviceDay: '2026-10-30',
      firstDepartures: {
        'yellow-red': '2026-10-30T09:00:00+03:00',
        brown: '2026-10-30T18:20:00+03:00',
        blue: '2026-10-30T18:00:00+03:00',
        purple: '2026-10-30T20:30:00+03:00',
      },
    },
  },
  tomorrow: { kind: 'holiday', name: 'Cumhuriyet Bayramı' },
}

/** What the day's banner reads on the holiday. */
const holidayBanner =
  'Cumhuriyet Bayramı · no timetable today. Buses are shown live, without their line or arrival times.'

/** The page, loaded, at this time on the backend's clock. */
async function page(time: string) {
  backendTime = new Date(time)
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('button', { name: 'Which stop are you at?' })
  return { user }
}

/** What the banners on the map read, top to bottom. */
const banners = () => screen.queryAllByRole('status').map((banner) => banner.textContent)

test('on a holiday a banner on the map names it and says how the vehicles are shown, and the stop finder stays', async () => {
  live = liveWith({ day: holiday, vehicles: [vehicle('06 DF 8063')] })

  await page('2026-10-28T10:15:00+03:00')

  await waitFor(() => expect(banners()).toEqual([holidayBanner]))
  // The holiday's name is what stands out.
  expect(screen.getByText('Cumhuriyet Bayramı').tagName).toBe('STRONG')
  expect(screen.getByRole('button', { name: 'Which stop are you at?' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Unknown Ring 06 DF 8063' })).toBeDefined()
})

/** What the response says of Sunday 20 September 2026, whose timetable is unavailable until the semester starts. */
const unavailable: LiveDay = {
  today: {
    kind: 'unavailable',
    back: {
      serviceDay: '2026-09-28',
      firstDepartures: {
        'yellow-red': '2026-09-28T09:00:00+03:00',
        brown: '2026-09-28T18:20:00+03:00',
        blue: '2026-09-28T18:00:00+03:00',
        purple: '2026-09-28T20:30:00+03:00',
      },
    },
  },
  tomorrow: { kind: 'unavailable' },
}

test('on a day whose timetable is unavailable the banner says that', async () => {
  live = liveWith({ day: unavailable })

  await page('2026-09-20T10:15:00+03:00')

  await waitFor(() =>
    expect(banners()).toEqual([
      'Timetable unavailable today. Buses are shown live, without their line or arrival times.',
    ]),
  )
  expect(screen.getByText('Timetable unavailable').tagName).toBe('STRONG')
})

test("while upstream can't be reached on a day with no timetable, a banner under the day's reads only that live positions are unavailable", async () => {
  live = liveWith({ day: holiday, upstreamUnreachable: true })

  await page('2026-10-28T10:15:00+03:00')

  // There are no estimates to fall back on.
  await waitFor(() => expect(banners()).toEqual([holidayBanner, 'Live positions unavailable right now.']))
})

test("a page that loses contact on a day with no timetable says so under the day's banner, which goes with the response it came in", async () => {
  vi.useFakeTimers()
  /** Lets `ms` pass on the phone. */
  const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  live = liveWith({ day: holiday })
  backendTime = new Date('2026-10-28T10:15:00+03:00')
  render(<App />)
  await after(0)
  expect(banners()).toEqual([holidayBanner])

  vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'))
  await after(10_000)
  expect(banners()).toEqual([holidayBanner, 'No connection · last updated 10:15:00'])

  // A response a minute old isn't shown, and the page doesn't know the day without one.
  await after(50_000)
  expect(banners()).toEqual(['No connection · last updated 10:15:00'])
})

/** Every paragraph of the open sheet under its title, top to bottom. A stop sheet's heading is none. */
const said = () => {
  const sheet = screen.getByRole('heading', { level: 2 }).closest('section')!
  return [...sheet.querySelectorAll('p')].map((part) => part.textContent)
}

/** What the rows of the open vehicle sheet are named, top to bottom. */
const terms = () => screen.queryAllByRole('term').map((term) => term.textContent)

test.each([
  ['on a holiday', '2026-10-28T10:15:00+03:00', holiday, 'Line unknown · Cumhuriyet Bayramı'],
  ['on a day whose timetable is unavailable', '2026-09-20T10:15:00+03:00', unavailable, 'Line unknown · timetable unavailable'],
])("%s a pin's sheet says why its vehicle has no line, and names no departure", async (_, time, day, why) => {
  live = liveWith({ day, vehicles: [vehicle('06 DF 8063')] })
  const { user } = await page(time)

  await user.click(await screen.findByRole('button', { name: 'Unknown Ring 06 DF 8063' }))

  expect(screen.getByRole('heading', { name: 'Unknown Ring' })).toBeDefined()
  expect(said()).toEqual([why, 'No timetable today, so no line and no arrival estimate.'])
  expect(terms()).toEqual(['Plate', 'Listed at'])
})

/** Opens the sheet of the stop with this name from its sign on the map. */
async function openStop(user: ReturnType<typeof userEvent.setup>, stop: string) {
  await user.click(await within(screen.getByTestId('map')).findByRole('button', { name: stop }))
  await screen.findByRole('heading', { name: stop })
}

test('on a day with no timetable a stop sheet lists nothing, the vehicles on the map included: it says when the timetable is back, and the first departure of each line a rider can board there', async () => {
  live = liveWith({ day: unavailable, vehicles: [vehicle('06 DF 8063')] })
  const { user } = await page('2026-09-20T10:15:00+03:00')

  await openStop(user, 'Makine Mühendisliği')

  // Gri doesn't pass Makine Mühendisliği, and Sarı-Kırmızı is one line, which passes it twice.
  await waitFor(() =>
    expect(said()).toEqual([
      'No timetable today, so no arrival times here.',
      'Timetable back Mon 28 Sept:',
      'Sarı-Kırmızı Ring first 09:00',
      'Kahverengi Ring first 18:20',
      'Lacivert Ring first 18:00',
      'Mor Ring first 20:30',
    ]),
  )
})

test('a timetable that is back on the next service day is back "tomorrow", with the day and its date after it', async () => {
  // The holiday's second day, after midnight: Friday on the calendar, and Thursday's service day until 06:00.
  live = liveWith({ day: { today: holiday.today } })
  const { user } = await page('2026-10-30T00:30:00+03:00')

  await openStop(user, 'Kolej')

  await waitFor(() =>
    expect(said()).toEqual([
      'No timetable today, so no arrival times here.',
      'Timetable back tomorrow (Fri 30 Oct):',
      'Sarı-Kırmızı Ring first 09:00',
    ]),
  )
})

test('at a stop where no line that runs the day the timetable is back can be boarded, the sheet says that no line stops there', async () => {
  live = liveWith({ day: unavailable })
  const { user } = await page('2026-09-20T10:15:00+03:00')

  // Only Gri passes Teknokent Karşısı, and it doesn't run on a Monday.
  await openStop(user, 'Teknokent Karşısı')

  await waitFor(() =>
    expect(said()).toEqual([
      'No timetable today, so no arrival times here.',
      'Timetable back Mon 28 Sept, no line stops here.',
    ]),
  )
})

test('with no later timetable entered, the stop sheet stops after its first sentence', async () => {
  // The day after the last semester entered.
  live = liveWith({ day: { today: { kind: 'unavailable' }, tomorrow: { kind: 'unavailable' } } })
  const { user } = await page('2027-06-20T10:15:00+03:00')

  await openStop(user, 'Makine Mühendisliği')

  await waitFor(() => expect(said()).toEqual(['No timetable today, so no arrival times here.']))
  expect(banners()).toEqual([
    'Timetable unavailable today. Buses are shown live, without their line or arrival times.',
  ])
})

/** What the response says of a line that is finished on the eve of a day with no timetable. */
const finished = { noEstimates: true, finished: true } as const

test('on the eve of a holiday a finished line reads only that, and one line under the finished lines says that tomorrow has no timetable', async () => {
  // Tuesday 27 October, with Mor still to depart.
  live = liveWith({
    departures: [{ line: 'purple', time: '2026-10-27T20:30:00+03:00', state: 'notDeparted' }],
    lines: { 'yellow-red': finished, brown: finished, blue: finished, purple: { noEstimates: true } },
    day: { tomorrow: { kind: 'holiday', name: 'Cumhuriyet Bayramı' } },
  })
  const { user } = await page('2026-10-27T20:20:00+03:00')

  await openStop(user, 'İİBF')

  // Lacivert doesn't pass İİBF.
  await waitFor(() =>
    expect(said()).toEqual([
      'Mor Ring',
      'Departs A1 Kapısı at 20:30',
      "Estimates for Mor Ring aren't reliable enough to show.",
      'Sarı-Kırmızı Ring finished for today',
      'Kahverengi Ring finished for today',
      'No timetable tomorrow (Cumhuriyet Bayramı)',
    ]),
  )
  // Today has its timetable, so the map has no banner.
  expect(banners()).toEqual([])
})

test('on the eve of a day whose timetable is unavailable, the line under the finished lines says that', async () => {
  // Saturday 19 June 2027, the last day of the last semester entered.
  live = liveWith({ lines: { 'gray-day': finished }, day: { tomorrow: { kind: 'unavailable' } } })
  const { user } = await page('2027-06-19T19:00:00+03:00')

  await openStop(user, 'Kolej')

  await waitFor(() =>
    expect(said()).toEqual([
      'No more buses here today.',
      'Gri Ring Sabah finished for today',
      'Timetable unavailable tomorrow',
    ]),
  )
})

test('the line about tomorrow shows only under a finished line', async () => {
  // The eve's morning: no line is finished yet.
  live = liveWith({
    departures: [{ line: 'yellow-red', time: '2026-10-27T10:20:00+03:00', state: 'notDeparted' }],
    lines: { 'yellow-red': { noEstimates: true } },
    day: { tomorrow: { kind: 'holiday', name: 'Cumhuriyet Bayramı' } },
  })
  const { user } = await page('2026-10-27T10:15:00+03:00')

  await openStop(user, 'Kolej')

  await waitFor(() =>
    expect(said()).toEqual([
      'Sarı Ring',
      'Departs A2 Metro Çıkışı at 10:20',
      "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show.",
    ]),
  )
})
